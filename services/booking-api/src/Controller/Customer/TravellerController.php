<?php

declare(strict_types=1);

namespace App\Controller\Customer;

use App\Domain\BookingStatus;
use App\Domain\PublicationStatus;
use App\Dto\ReviewInput;
use App\Entity\Booking;
use App\Entity\Favorite;
use App\Entity\Property;
use App\Entity\Review;
use App\Http\ApiException;
use App\Http\Presenter;
use App\Http\Query;
use App\Invoice\InvoiceRenderer;
use App\Repository\BookingRepository;
use App\Review\ReviewService;
use App\Security\ApiUser;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\Clock\ClockInterface;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Attribute\MapRequestPayload;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Uid\Uuid;

/** Reviews, invoices, favourites and personal data of a traveller. */
final class TravellerController
{
    public function __construct(
        private readonly BookingRepository $bookings,
        private readonly ReviewService $reviews,
        private readonly InvoiceRenderer $invoices,
        private readonly EntityManagerInterface $em,
        private readonly ClockInterface $clock,
    ) {
    }

    #[Route('/api/bookings/{id}/review', methods: ['POST'])]
    public function review(string $id, #[CurrentUser] ApiUser $user, #[MapRequestPayload] ReviewInput $in): JsonResponse
    {
        $review = $this->reviews->submit($this->own($id, $user), $in->rating, trim($in->comment), $in->locale);

        return new JsonResponse(Presenter::review($review), 201);
    }

    #[Route('/api/bookings/{id}/invoice', methods: ['GET'])]
    public function invoice(string $id, #[CurrentUser] ApiUser $user): Response
    {
        $booking = $this->own($id, $user);
        if (null === $booking->getPaidAt()) {
            throw new ApiException(409, 'There is no invoice for an unpaid booking.');
        }

        return self::pdf($this->invoices->render($booking), $booking);
    }

    /** @internal shared with the partner controller */
    public static function pdf(string $content, Booking $booking): Response
    {
        return new Response($content, 200, [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => \sprintf('attachment; filename="facture-%s.pdf"', $booking->getReference()),
            'Cache-Control' => 'private, no-store',
        ]);
    }

    #[Route('/api/favorites', methods: ['GET'])]
    public function favorites(Request $request, #[CurrentUser] ApiUser $user): JsonResponse
    {
        $locale = Query::locale($request);
        $items = $this->em->getRepository(Favorite::class)->findBy(['customerId' => $user->getId()], ['createdAt' => 'DESC']);

        return new JsonResponse(['items' => array_values(array_map(
            static fn (Favorite $f) => Presenter::property($f->getProperty(), $locale),
            array_filter($items, static fn (Favorite $f) => $f->getProperty()->isPublished()),
        ))]);
    }

    #[Route('/api/favorites/{propertyId}', methods: ['PUT'])]
    public function addFavorite(string $propertyId, #[CurrentUser] ApiUser $user): JsonResponse
    {
        $property = Uuid::isValid($propertyId) ? $this->em->find(Property::class, $propertyId) : null;
        if (null === $property || PublicationStatus::Published !== $property->getStatus()) {
            throw new ApiException(404, 'Property not found.');
        }
        $repo = $this->em->getRepository(Favorite::class);
        if (null === $repo->findOneBy(['customerId' => $user->getId(), 'property' => $property])) {
            if ($repo->count(['customerId' => $user->getId()]) >= 200) {
                throw new ApiException(409, 'Too many favourites.');
            }
            $this->em->persist(new Favorite($user->getId(), $property, $this->clock->now()));
            $this->em->flush();
        }

        return new JsonResponse(null, 204);
    }

    #[Route('/api/favorites/{propertyId}', methods: ['DELETE'])]
    public function removeFavorite(string $propertyId, #[CurrentUser] ApiUser $user): JsonResponse
    {
        if (Uuid::isValid($propertyId) && null !== ($property = $this->em->find(Property::class, $propertyId))) {
            $favorite = $this->em->getRepository(Favorite::class)->findOneBy(['customerId' => $user->getId(), 'property' => $property]);
            if (null !== $favorite) {
                $this->em->remove($favorite);
                $this->em->flush();
            }
        }

        return new JsonResponse(null, 204);
    }

    /** GDPR right of access: everything this service holds about the traveller, as JSON. */
    #[Route('/api/account/export', methods: ['GET'])]
    public function export(#[CurrentUser] ApiUser $user): JsonResponse
    {
        $bookings = $this->bookings->forCustomer($user->getId());
        $reviews = $this->em->createQuery('SELECT r FROM App\Entity\Review r JOIN r.booking b WHERE b.customerId = :c')
            ->setParameter('c', $user->getId())->getResult();
        $favorites = $this->em->getRepository(Favorite::class)->findBy(['customerId' => $user->getId()]);

        return new JsonResponse([
            'exportedAt' => $this->clock->now()->format(\DATE_ATOM),
            'customerId' => $user->getId(),
            'bookings' => array_map(static fn (Booking $b) => Presenter::booking($b), $bookings),
            'reviews' => array_map(static fn (Review $r) => Presenter::review($r), $reviews),
            'favorites' => array_map(static fn (Favorite $f) => ['property' => $f->getProperty()->getName(), 'since' => $f->getCreatedAt()->format(\DATE_ATOM)], $favorites),
        ], 200, ['Content-Disposition' => 'attachment; filename="safarhub-mes-donnees.json"']);
    }

    /**
     * GDPR right to erasure. Refused while a stay is still to come (cancel it
     * first). Names and contact details are erased; amounts are kept, because
     * invoices must be kept for accounting.
     */
    #[Route('/api/account', methods: ['DELETE'])]
    public function erase(#[CurrentUser] ApiUser $user): JsonResponse
    {
        $bookings = $this->bookings->forCustomer($user->getId());
        $active = array_filter($bookings, static fn (Booking $b) => \in_array($b->getStatus(), [BookingStatus::HELD, BookingStatus::CONFIRMED, BookingStatus::CHECKED_IN], true));
        if ([] !== $active) {
            throw new ApiException(409, 'Cancel your upcoming bookings before deleting your account.', ['bookings' => array_values(array_map(static fn (Booking $b) => $b->getReference(), $active))]);
        }
        $now = $this->clock->now();
        foreach ($bookings as $booking) {
            $booking->anonymize($now);
        }
        foreach ($this->em->createQuery('SELECT r FROM App\Entity\Review r JOIN r.booking b WHERE b.customerId = :c')->setParameter('c', $user->getId())->getResult() as $review) {
            $review->anonymize();
        }
        foreach ($this->em->getRepository(Favorite::class)->findBy(['customerId' => $user->getId()]) as $favorite) {
            $this->em->remove($favorite);
        }
        $this->em->flush();

        return new JsonResponse(['anonymizedBookings' => \count($bookings)]);
    }

    private function own(string $id, ApiUser $user): Booking
    {
        $booking = Uuid::isValid($id) ? $this->bookings->find($id) : null;
        if (null === $booking || $booking->getCustomerId() !== $user->getId()) {
            throw new ApiException(404, 'Booking not found.');
        }

        return $booking;
    }
}

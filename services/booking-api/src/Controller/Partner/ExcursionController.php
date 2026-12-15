<?php

declare(strict_types=1);

namespace App\Controller\Partner;

use App\Booking\BookingService;
use App\Domain\CancellationPolicy;
use App\Domain\LocalizedText;
use App\Domain\PublicationStatus;
use App\Dto\CancelInput;
use App\Dto\DeparturesInput;
use App\Dto\ExcursionInput;
use App\Entity\Departure;
use App\Entity\Excursion;
use App\Http\ApiException;
use App\Http\Presenter;
use App\Security\ApiUser;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\Clock\ClockInterface;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpKernel\Attribute\MapRequestPayload;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;

/** Extranet: excursions and their departures. */
#[Route('/api/partner')]
final class ExcursionController
{
    public function __construct(
        private readonly EntityManagerInterface $em,
        private readonly PartnerAccess $access,
        private readonly BookingService $bookings,
        private readonly ClockInterface $clock,
    ) {
    }

    #[Route('/excursions', methods: ['GET'])]
    public function list(#[CurrentUser] ApiUser $user): JsonResponse
    {
        $qb = $this->em->createQueryBuilder()->select('e')->from(Excursion::class, 'e')->orderBy('e.city', 'ASC');
        if (!$user->isAdmin()) {
            $qb->where('e.orgId = :org')->setParameter('org', (string) $user->getOrg());
        }

        return new JsonResponse(['items' => array_map(Presenter::partnerExcursion(...), $qb->getQuery()->getResult())]);
    }

    #[Route('/excursions', methods: ['POST'])]
    public function create(#[CurrentUser] ApiUser $user, #[MapRequestPayload] ExcursionInput $in): JsonResponse
    {
        $excursion = new Excursion(
            PartnerAccess::targetOrg($user, $in->orgId), LocalizedText::clean($in->title), LocalizedText::clean($in->description),
            trim($in->city), trim($in->meetingPoint), $in->durationHours, array_values(array_unique($in->includes)),
            $in->priceAdult, $in->priceChild, CancellationPolicy::from($in->cancellationPolicy),
        );
        $this->em->persist($excursion);
        $this->em->flush();

        return new JsonResponse(Presenter::partnerExcursion($excursion), 201);
    }

    #[Route('/excursions/{id}', methods: ['PUT'])]
    public function update(string $id, #[CurrentUser] ApiUser $user, #[MapRequestPayload] ExcursionInput $in): JsonResponse
    {
        $excursion = $this->access->excursion($id, $user);
        $excursion->update(
            LocalizedText::clean($in->title), LocalizedText::clean($in->description), trim($in->city), trim($in->meetingPoint),
            $in->durationHours, array_values(array_unique($in->includes)), $in->priceAdult, $in->priceChild, CancellationPolicy::from($in->cancellationPolicy),
        );
        $this->em->flush();

        return new JsonResponse(Presenter::partnerExcursion($excursion));
    }

    #[Route('/excursions/{id}/status', methods: ['POST'])]
    public function status(string $id, Request $request, #[CurrentUser] ApiUser $user): JsonResponse
    {
        $excursion = $this->access->excursion($id, $user);
        $status = PublicationStatus::tryFrom((string) ($request->toArray()['status'] ?? ''));
        if (null === $status) {
            throw new ApiException(422, 'Unknown status.', ['status' => ['draft, published or archived.']]);
        }
        $excursion->setStatus($status);
        $this->em->flush();

        return new JsonResponse(Presenter::partnerExcursion($excursion));
    }

    #[Route('/excursions/{id}/departures', methods: ['GET'])]
    public function departures(string $id, #[CurrentUser] ApiUser $user): JsonResponse
    {
        $excursion = $this->access->excursion($id, $user);
        $items = $this->em->createQuery(
            'SELECT d FROM App\Entity\Departure d WHERE d.excursion = :e AND d.startsAt > :from ORDER BY d.startsAt ASC'
        )->setParameters(\App\Doctrine\Params::of(['e' => $excursion, 'from' => $this->clock->now()->modify('-1 day')]))->setMaxResults(200)->getResult();

        return new JsonResponse(['items' => array_map(static fn (Departure $d) => Presenter::departure($d, true), $items)]);
    }

    /** Creates departures in bulk, skipping the slots that already exist. */
    #[Route('/excursions/{id}/departures', methods: ['POST'])]
    public function addDepartures(string $id, #[CurrentUser] ApiUser $user, #[MapRequestPayload] DeparturesInput $in): JsonResponse
    {
        $excursion = $this->access->excursion($id, $user);
        $from = new \DateTimeImmutable($in->from);
        $to = new \DateTimeImmutable($in->to);
        if ($to < $from || $from->diff($to)->days > 180) {
            throw new ApiException(422, 'Invalid period.', ['to' => ['At most 180 days after "from".']]);
        }
        $zone = new \DateTimeZone(BookingService::TIMEZONE);
        $existing = array_map(
            static fn (array $r) => $r['startsAt']->format(\DATE_ATOM),
            $this->em->createQuery('SELECT d.startsAt FROM App\Entity\Departure d WHERE d.excursion = :e')->setParameter('e', $excursion->getId(), 'uuid')->getArrayResult(),
        );
        $now = $this->clock->now();
        $created = 0;
        for ($day = $from; $day <= $to; $day = $day->modify('+1 day')) {
            if (!\in_array((int) $day->format('N'), $in->weekdays, true)) {
                continue;
            }
            $startsAt = (new \DateTimeImmutable($day->format('Y-m-d').' '.$in->time, $zone))->setTimezone(new \DateTimeZone('UTC'));
            if ($startsAt <= $now || \in_array($startsAt->format(\DATE_ATOM), $existing, true)) {
                continue;
            }
            $this->em->persist(new Departure($excursion, $startsAt, $in->capacity));
            ++$created;
        }
        $this->em->flush();

        return new JsonResponse(['created' => $created], 201);
    }

    /** Cancels a departure: every traveller on it is cancelled and refunded in full. */
    #[Route('/departures/{id}/cancel', methods: ['POST'])]
    public function cancelDeparture(string $id, #[CurrentUser] ApiUser $user, #[MapRequestPayload] ?CancelInput $in = null): JsonResponse
    {
        $departure = $this->access->departure($id, $user);
        if (!$departure->isOpen()) {
            throw new ApiException(409, 'This departure is already cancelled.');
        }
        $count = $this->bookings->cancelDeparture($departure, $user, $in?->reason ?: 'Departure cancelled by the organiser');

        return new JsonResponse(['cancelledBookings' => $count] + Presenter::departure($departure, true));
    }
}

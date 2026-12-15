<?php

declare(strict_types=1);

namespace App\Controller\Partner;

use App\Booking\BookingService;
use App\Domain\CancellationPolicy;
use App\Domain\LocalizedText;
use App\Domain\PropertyType;
use App\Domain\PublicationStatus;
use App\Dto\CalendarInput;
use App\Dto\PropertyInput;
use App\Dto\RoomTypeInput;
use App\Entity\Property;
use App\Entity\RoomNight;
use App\Entity\RoomType;
use App\Http\ApiException;
use App\Http\Presenter;
use App\Http\Query;
use App\Inventory\InventoryService;
use App\Security\ApiUser;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\Clock\ClockInterface;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpKernel\Attribute\MapRequestPayload;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;

/** Extranet: a partner's properties, room types and rate calendar. */
#[Route('/api/partner')]
final class PropertyController
{
    /** New room types get inventory for this many days ahead. */
    public const INVENTORY_DAYS = 366;

    public function __construct(
        private readonly EntityManagerInterface $em,
        private readonly PartnerAccess $access,
        private readonly InventoryService $inventory,
        private readonly BookingService $bookings,
        private readonly ClockInterface $clock,
    ) {
    }

    #[Route('/properties', methods: ['GET'])]
    public function list(#[CurrentUser] ApiUser $user): JsonResponse
    {
        $qb = $this->em->createQueryBuilder()->select('p')->from(Property::class, 'p')->orderBy('p.name', 'ASC');
        if (!$user->isAdmin()) {
            $qb->where('p.orgId = :org')->setParameter('org', (string) $user->getOrg());
        }

        return new JsonResponse(['items' => array_map(Presenter::partnerProperty(...), $qb->getQuery()->getResult())]);
    }

    #[Route('/properties', methods: ['POST'])]
    public function create(#[CurrentUser] ApiUser $user, #[MapRequestPayload] PropertyInput $in): JsonResponse
    {
        $property = new Property(
            PartnerAccess::targetOrg($user, $in->orgId), trim($in->name), PropertyType::from($in->type), trim($in->city), trim($in->address),
            LocalizedText::clean($in->description), $in->stars, array_values(array_unique($in->amenities)),
            CancellationPolicy::from($in->cancellationPolicy), $in->touristTaxPerAdultNight, $in->checkInTime, $in->checkOutTime, $this->clock->now(),
        );
        $this->em->persist($property);
        $this->em->flush();

        return new JsonResponse(Presenter::partnerProperty($property), 201);
    }

    #[Route('/properties/{id}', methods: ['GET'])]
    public function show(string $id, #[CurrentUser] ApiUser $user): JsonResponse
    {
        return new JsonResponse(Presenter::partnerProperty($this->access->property($id, $user)));
    }

    #[Route('/properties/{id}', methods: ['PUT'])]
    public function update(string $id, #[CurrentUser] ApiUser $user, #[MapRequestPayload] PropertyInput $in): JsonResponse
    {
        $property = $this->access->property($id, $user);
        $property->update(
            trim($in->name), PropertyType::from($in->type), trim($in->city), trim($in->address), LocalizedText::clean($in->description), $in->stars,
            array_values(array_unique($in->amenities)), CancellationPolicy::from($in->cancellationPolicy), $in->touristTaxPerAdultNight,
            $in->checkInTime, $in->checkOutTime, $this->clock->now(),
        );
        $this->em->flush();

        return new JsonResponse(Presenter::partnerProperty($property));
    }

    /** Publish, unpublish (draft) or archive. Existing bookings are kept either way. */
    #[Route('/properties/{id}/status', methods: ['POST'])]
    public function status(string $id, Request $request, #[CurrentUser] ApiUser $user): JsonResponse
    {
        $property = $this->access->property($id, $user);
        $status = PublicationStatus::tryFrom((string) ($request->toArray()['status'] ?? ''));
        if (null === $status) {
            throw new ApiException(422, 'Unknown status.', ['status' => ['draft, published or archived.']]);
        }
        if (PublicationStatus::Published === $status && 0 === $property->getRoomTypes()->filter(static fn (RoomType $t) => $t->isActive())->count()) {
            throw new ApiException(409, 'Add at least one room type before publishing.');
        }
        $property->setStatus($status, $this->clock->now());
        $this->em->flush();

        return new JsonResponse(Presenter::partnerProperty($property));
    }

    #[Route('/properties/{id}/room-types', methods: ['POST'])]
    public function addRoomType(string $id, #[CurrentUser] ApiUser $user, #[MapRequestPayload] RoomTypeInput $in): JsonResponse
    {
        $property = $this->access->property($id, $user);
        $type = new RoomType($property, LocalizedText::clean($in->name), LocalizedText::clean($in->description), $in->maxGuests, $in->totalUnits, $in->basePrice);
        $property->getRoomTypes()->add($type);
        $this->em->persist($type);
        $this->em->flush();
        $today = $this->bookings->today();
        $this->inventory->ensureNights($type, $today, $today->modify('+'.self::INVENTORY_DAYS.' days'));

        return new JsonResponse(Presenter::partnerRoomType($type), 201);
    }

    /**
     * Updates the room type. Changing the number of units does not rewrite the
     * calendar (nights may already be sold): use the calendar for that.
     */
    #[Route('/room-types/{id}', methods: ['PUT'])]
    public function updateRoomType(string $id, #[CurrentUser] ApiUser $user, #[MapRequestPayload] RoomTypeInput $in): JsonResponse
    {
        $type = $this->access->roomType($id, $user);
        $type->update(LocalizedText::clean($in->name), LocalizedText::clean($in->description), $in->maxGuests, $in->totalUnits, $in->basePrice, $in->active);
        $this->em->flush();

        return new JsonResponse(Presenter::partnerRoomType($type));
    }

    /** Rate and availability calendar, at most 93 nights at a time. */
    #[Route('/room-types/{id}/calendar', methods: ['GET'])]
    public function calendar(string $id, Request $request, #[CurrentUser] ApiUser $user): JsonResponse
    {
        $type = $this->access->roomType($id, $user);
        $from = Query::date($request, 'from') ?? $this->bookings->today();
        $to = Query::date($request, 'to') ?? $from->modify('+31 days');
        if ($to <= $from || $from->diff($to)->days > 93) {
            throw new ApiException(400, 'Choose between 1 and 93 nights.');
        }
        $nights = $this->em->createQuery(
            'SELECT n FROM App\Entity\RoomNight n WHERE n.roomType = :t AND n.night >= :from AND n.night < :to ORDER BY n.night ASC'
        )->setParameters(\App\Doctrine\Params::of(['t' => $type, 'from' => $from, 'to' => $to], ['from', 'to']))->getResult();

        return new JsonResponse([
            'roomType' => Presenter::partnerRoomType($type),
            'nights' => array_map(static fn (RoomNight $n) => Presenter::night($n), $nights),
        ]);
    }

    #[Route('/room-types/{id}/calendar', methods: ['PUT'])]
    public function updateCalendar(string $id, #[CurrentUser] ApiUser $user, #[MapRequestPayload] CalendarInput $in): JsonResponse
    {
        $type = $this->access->roomType($id, $user);
        $from = new \DateTimeImmutable($in->from);
        $to = new \DateTimeImmutable($in->to);
        if ($to <= $from || $from->diff($to)->days > 366) {
            throw new ApiException(422, 'Invalid period.', ['to' => ['Between 1 and 366 nights after "from".']]);
        }
        if ($from < $this->bookings->today()) {
            throw new ApiException(422, 'Past nights cannot be changed.', ['from' => ['The period starts in the past.']]);
        }
        if (null === $in->price && null === $in->allotment && null === $in->closed) {
            throw new ApiException(422, 'Nothing to change.');
        }
        $result = $this->em->wrapInTransaction(fn () => $this->inventory->updateCalendar(
            $type, $from, $to, array_map('intval', $in->weekdays), $in->price, $in->allotment, $in->closed,
        ));

        return new JsonResponse($result);
    }
}

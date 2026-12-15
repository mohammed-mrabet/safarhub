<?php

declare(strict_types=1);

namespace App\Controller\Partner;

use App\Booking\BookingService;
use App\Domain\BookingStatus;
use App\Dto\TransitionInput;
use App\Entity\Booking;
use App\Http\ApiException;
use App\Http\Pagination;
use App\Http\Presenter;
use App\Http\Query;
use App\Repository\BookingRepository;
use App\Controller\Customer\TravellerController;
use App\Invoice\InvoiceRenderer;
use App\Security\ApiUser;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\Clock\ClockInterface;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpKernel\Attribute\MapRequestPayload;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Uid\Uuid;
use Symfony\Component\Workflow\WorkflowInterface;
use Symfony\Component\DependencyInjection\Attribute\Autowire;

/** Extranet: bookings received, arrivals and departures, dashboard. */
#[Route('/api/partner')]
final class BookingController
{
    public function __construct(
        private readonly BookingRepository $bookings,
        private readonly BookingService $service,
        private readonly EntityManagerInterface $em,
        private readonly ClockInterface $clock,
        #[Autowire(service: 'state_machine.booking')]
        private readonly WorkflowInterface $workflow,
    ) {
    }

    #[Route('/bookings', methods: ['GET'])]
    public function list(Request $request, #[CurrentUser] ApiUser $user): JsonResponse
    {
        $status = Query::string($request, 'status', 20);
        if (null !== $status && !\in_array($status, [BookingStatus::HELD, BookingStatus::CONFIRMED, BookingStatus::CHECKED_IN, BookingStatus::COMPLETED, BookingStatus::CANCELLED, BookingStatus::NO_SHOW], true)) {
            throw new ApiException(400, 'Unknown status.');
        }
        $from = Query::date($request, 'from');
        $to = Query::date($request, 'to');
        $page = Query::int($request, 'page', 1, 1, 1000);
        $size = Query::int($request, 'size', 25, 1, 100);
        $result = $this->bookings->searchForPartner($user, [
            'status' => $status,
            'from' => $from,
            'to' => $to?->modify('+1 day'),
            'propertyId' => Query::string($request, 'propertyId', 36),
            'q' => Query::string($request, 'q', 60),
        ], $page, $size);

        return Pagination::response(
            array_map(fn (Booking $b) => Presenter::booking($b, 'fr', $this->transitions($b), true), $result['items']),
            $result['total'], $page, $size,
        );
    }

    #[Route('/bookings/{id}', methods: ['GET'])]
    public function show(string $id, #[CurrentUser] ApiUser $user): JsonResponse
    {
        $booking = $this->find($id, $user);

        return new JsonResponse(Presenter::booking($booking, 'fr', $this->transitions($booking), true));
    }

    /** Arrival, departure, no-show, or cancellation by the partner (full refund). */
    #[Route('/bookings/{id}/transitions', methods: ['POST'])]
    public function transition(string $id, #[CurrentUser] ApiUser $user, #[MapRequestPayload] TransitionInput $in): JsonResponse
    {
        $booking = $this->find($id, $user);
        if ($booking->getVersion() !== $in->expectedVersion) {
            throw new ApiException(409, 'This booking was changed by someone else. Reload it and try again.');
        }
        if ('cancel' === $in->transition) {
            if ('' === trim($in->reason)) {
                throw new ApiException(422, 'Give the traveller a reason.', ['reason' => ['Required to cancel.']]);
            }
            $booking = $this->service->cancel($booking, $user, trim($in->reason));
        } else {
            $booking = $this->service->applyPartnerTransition($booking, $in->transition, $user);
        }

        return new JsonResponse(Presenter::booking($booking, 'fr', $this->transitions($booking), true));
    }

    #[Route('/bookings/{id}/invoice', methods: ['GET'])]
    public function invoice(string $id, #[CurrentUser] ApiUser $user, InvoiceRenderer $invoices): \Symfony\Component\HttpFoundation\Response
    {
        $booking = $this->find($id, $user);
        if (null === $booking->getPaidAt()) {
            throw new ApiException(409, 'There is no invoice for an unpaid booking.');
        }

        return TravellerController::pdf($invoices->render($booking), $booking);
    }

    /** Today's arrivals and departures, occupancy of the next 30 nights, revenue of the month. */
    #[Route('/dashboard', methods: ['GET'])]
    public function dashboard(#[CurrentUser] ApiUser $user): JsonResponse
    {
        $today = $this->service->today();
        $org = $user->isAdmin() ? null : (string) $user->getOrg();
        $scope = null === $org ? '' : ' AND b.orgId = :org';
        $params = null === $org ? [] : ['org' => $org];

        $arrivals = $this->em->createQuery('SELECT b FROM App\Entity\Booking b WHERE b.checkIn = :d AND b.status IN (:s)'.$scope)
            ->setParameters(\App\Doctrine\Params::of($params + ['d' => $today, 's' => [BookingStatus::CONFIRMED, BookingStatus::CHECKED_IN]], ['d']))->getResult();
        $departures = $this->em->createQuery('SELECT b FROM App\Entity\Booking b WHERE b.checkOut = :d AND b.status IN (:s)'.$scope)
            ->setParameters(\App\Doctrine\Params::of($params + ['d' => $today, 's' => [BookingStatus::CHECKED_IN, BookingStatus::COMPLETED]], ['d']))->getResult();

        $monthStart = $today->modify('first day of this month');
        $revenue = (int) $this->em->createQuery('SELECT COALESCE(SUM(b.total), 0) FROM App\Entity\Booking b WHERE b.paidAt >= :m AND b.status IN (:s)'.$scope)
            ->setParameters(\App\Doctrine\Params::of($params + ['m' => $monthStart, 's' => [BookingStatus::CONFIRMED, BookingStatus::CHECKED_IN, BookingStatus::COMPLETED, BookingStatus::NO_SHOW]]))
            ->getSingleScalarResult();

        $occupancy = $this->em->createQuery(
            'SELECT COALESCE(SUM(n.sold), 0) AS sold, COALESCE(SUM(n.allotment), 0) AS allotment
               FROM App\Entity\RoomNight n JOIN n.roomType rt JOIN rt.property p
              WHERE n.night >= :from AND n.night < :to'.(null === $org ? '' : ' AND p.orgId = :org')
        )->setParameters(\App\Doctrine\Params::of($params + ['from' => $today, 'to' => $today->modify('+30 days')], ['from', 'to']))->getSingleResult();

        $byStatus = [];
        foreach ($this->em->createQuery('SELECT b.status, COUNT(b.id) AS n FROM App\Entity\Booking b WHERE b.createdAt >= :since'.$scope.' GROUP BY b.status')
            ->setParameters(\App\Doctrine\Params::of($params + ['since' => $this->clock->now()->modify('-30 days')]))->getArrayResult() as $row) {
            $byStatus[$row['status']] = (int) $row['n'];
        }

        $present = fn (Booking $b) => Presenter::booking($b, 'fr', $this->transitions($b), true);

        return new JsonResponse([
            'today' => $today->format('Y-m-d'),
            'arrivals' => array_map($present, $arrivals),
            'departures' => array_map($present, $departures),
            'revenueThisMonth' => $revenue,
            'occupancyNext30Days' => (int) $occupancy['allotment'] > 0 ? round((int) $occupancy['sold'] / (int) $occupancy['allotment'], 3) : null,
            'bookingsLast30DaysByStatus' => $byStatus,
        ]);
    }

    /** @return list<string> */
    private function transitions(Booking $b): array
    {
        $names = array_map(static fn ($t) => $t->getName(), $this->workflow->getEnabledTransitions($b));

        return array_values(array_filter($names, static fn (string $n) => !\in_array($n, ['confirm', 'expire'], true)
            && ($b->isStay() ? 'complete' !== $n : !\in_array($n, ['check_in', 'check_out'], true))));
    }

    private function find(string $id, ApiUser $user): Booking
    {
        $b = Uuid::isValid($id) ? $this->bookings->find($id) : null;

        return null !== $b && $user->canManage($b->getOrgId()) ? $b : throw new ApiException(404, 'Booking not found.');
    }
}

<?php

declare(strict_types=1);

namespace App\Controller\Public;

use App\Booking\BookingService;
use App\Domain\PropertyType;
use App\Domain\PublicationStatus;
use App\Entity\Departure;
use App\Entity\Excursion;
use App\Entity\Property;
use App\Http\ApiException;
use App\Http\Presenter;
use App\Http\Query;
use App\Inventory\AvailabilityQuery;
use App\Entity\Review;
use App\Review\ReviewService;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\Clock\ClockInterface;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\RateLimiter\RateLimiterFactoryInterface;
use Symfony\Component\Routing\Attribute\Route;

/** Public catalogue for the travellers' site: no account needed. */
#[Route('/api/public')]
final class CatalogController
{
    public function __construct(
        private readonly EntityManagerInterface $em,
        private readonly AvailabilityQuery $availability,
        private readonly ClockInterface $clock,
        private readonly BookingService $bookings,
        private readonly ReviewService $reviews,
        #[Autowire(service: 'limiter.search_per_ip')]
        private readonly RateLimiterFactoryInterface $searchLimiter,
    ) {
    }

    /** Cities with something to book, for the home page. */
    #[Route('/destinations', methods: ['GET'])]
    public function destinations(Request $request): JsonResponse
    {
        $this->limit($request);
        $published = PublicationStatus::Published->value;
        $hotels = $this->em->createQuery('SELECT p.city, COUNT(p.id) AS n FROM App\Entity\Property p WHERE p.status = :s GROUP BY p.city')
            ->setParameter('s', $published)->getArrayResult();
        $tours = $this->em->createQuery('SELECT e.city, COUNT(e.id) AS n FROM App\Entity\Excursion e WHERE e.status = :s GROUP BY e.city')
            ->setParameter('s', $published)->getArrayResult();
        $cities = [];
        foreach ($hotels as $row) {
            $cities[$row['city']] = ['city' => $row['city'], 'properties' => (int) $row['n'], 'excursions' => 0];
        }
        foreach ($tours as $row) {
            $cities[$row['city']] ??= ['city' => $row['city'], 'properties' => 0, 'excursions' => 0];
            $cities[$row['city']]['excursions'] = (int) $row['n'];
        }
        usort($cities, static fn ($a, $b) => ($b['properties'] + $b['excursions']) <=> ($a['properties'] + $a['excursions']) ?: strcmp($a['city'], $b['city']));

        return $this->cached(new JsonResponse(['items' => $cities]));
    }

    /**
     * Search. Without dates: the catalogue with "from" prices. With dates: only
     * properties that have a room for the guests on every night, cheapest first.
     */
    #[Route('/properties', methods: ['GET'])]
    public function properties(Request $request): JsonResponse
    {
        $this->limit($request);
        $locale = Query::locale($request);
        $city = Query::string($request, 'city');
        $type = Query::string($request, 'type', 20);
        if (null !== $type && null === PropertyType::tryFrom($type)) {
            throw new ApiException(400, 'Unknown property type.');
        }
        $guests = Query::int($request, 'guests', 2, 1, 12);
        [$from, $to] = $this->dates($request);
        $page = Query::int($request, 'page', 1, 1, 100);
        $size = 12;

        if (null === $from || null === $to) {
            $qb = $this->em->createQueryBuilder()->select('p', 'rt')->from(Property::class, 'p')
                ->leftJoin('p.roomTypes', 'rt', 'WITH', 'rt.active = true')
                ->where('p.status = :s')->setParameter('s', PublicationStatus::Published->value)
                ->orderBy('p.name', 'ASC');
            if (null !== $city) {
                $qb->andWhere('LOWER(p.city) = :city')->setParameter('city', mb_strtolower($city));
            }
            if (null !== $type) {
                $qb->andWhere('p.type = :type')->setParameter('type', $type);
            }
            $results = array_map(static function (Property $p) use ($locale): array {
                $prices = array_map(static fn ($rt) => $rt->getBasePrice(), $p->getRoomTypes()->toArray());

                return Presenter::property($p, $locale) + ['fromPrice' => [] === $prices ? null : min($prices), 'totalPrice' => null];
            }, $qb->getQuery()->getResult());
        } else {
            $byProperty = [];
            foreach ($this->availability->find($from, $to, ['city' => $city, 'type' => $type, 'guests' => $guests]) as $row) {
                $p = $row['roomType']->getProperty();
                $key = $p->getId()->toRfc4122();
                if (!isset($byProperty[$key]) || $row['total'] < $byProperty[$key]['totalPrice']) {
                    $byProperty[$key] = Presenter::property($p, $locale) + ['fromPrice' => intdiv($row['total'], max(1, (int) $from->diff($to)->days)), 'totalPrice' => $row['total']];
                }
            }
            $results = array_values($byProperty);
            usort($results, static fn ($a, $b) => $a['totalPrice'] <=> $b['totalPrice']);
        }

        return $this->cached(new JsonResponse([
            'items' => \array_slice($results, ($page - 1) * $size, $size),
            'total' => \count($results),
            'page' => $page,
            'size' => $size,
        ]));
    }

    #[Route('/properties/{slug}', methods: ['GET'], requirements: ['slug' => '[a-z0-9-]{3,120}'])]
    public function property(Request $request, string $slug): JsonResponse
    {
        $this->limit($request);
        $locale = Query::locale($request);
        $property = $this->em->getRepository(Property::class)->findOneBy(['slug' => $slug, 'status' => PublicationStatus::Published]);
        if (null === $property) {
            throw new ApiException(404, 'Property not found.');
        }
        [$from, $to] = $this->dates($request);
        $available = [];
        if (null !== $from && null !== $to) {
            foreach ($this->availability->find($from, $to, ['property' => $property]) as $row) {
                $available[$row['roomType']->getId()->toRfc4122()] = ['free' => $row['free'], 'total' => $row['total']];
            }
        }
        $rooms = [];
        foreach ($property->getRoomTypes() as $rt) {
            if ($rt->isActive()) {
                $rooms[] = Presenter::roomType($rt, $locale, $available[$rt->getId()->toRfc4122()] ?? (null === $from ? null : ['free' => 0, 'total' => null]));
            }
        }

        return $this->cached(new JsonResponse(Presenter::property($property, $locale, true) + [
            'reviews' => $this->reviews->summary(['property' => $property]) + ['latest' => $this->latest(['property' => $property->getId()])],
            'checkIn' => $from?->format('Y-m-d'),
            'checkOut' => $to?->format('Y-m-d'),
            'roomTypes' => $rooms,
        ]));
    }

    #[Route('/excursions', methods: ['GET'])]
    public function excursions(Request $request): JsonResponse
    {
        $this->limit($request);
        $locale = Query::locale($request);
        $city = Query::string($request, 'city');
        $qb = $this->em->createQueryBuilder()->select('e')->from(Excursion::class, 'e')
            ->where('e.status = :s')->setParameter('s', PublicationStatus::Published->value)
            ->orderBy('e.priceAdult', 'ASC');
        if (null !== $city) {
            $qb->andWhere('LOWER(e.city) = :city')->setParameter('city', mb_strtolower($city));
        }
        $items = array_map(static fn (Excursion $e) => Presenter::excursion($e, $locale), $qb->getQuery()->getResult());

        return $this->cached(new JsonResponse(['items' => $items, 'total' => \count($items)]));
    }

    #[Route('/excursions/{slug}', methods: ['GET'], requirements: ['slug' => '[a-z0-9-]{3,120}'])]
    public function excursion(Request $request, string $slug): JsonResponse
    {
        $this->limit($request);
        $locale = Query::locale($request);
        $excursion = $this->em->getRepository(Excursion::class)->findOneBy(['slug' => $slug, 'status' => PublicationStatus::Published]);
        if (null === $excursion) {
            throw new ApiException(404, 'Excursion not found.');
        }
        $now = $this->clock->now();
        $departures = $this->em->createQueryBuilder()->select('d')->from(Departure::class, 'd')
            ->where('d.excursion = :e AND d.status = :open AND d.startsAt > :from AND d.startsAt < :until')
            ->setParameters(\App\Doctrine\Params::of(['e' => $excursion, 'open' => Departure::OPEN, 'from' => $now->modify(BookingService::EXCURSION_CUTOFF), 'until' => $now->modify('+90 days')]))
            ->orderBy('d.startsAt', 'ASC')->setMaxResults(60)
            ->getQuery()->getResult();

        return $this->cached(new JsonResponse(Presenter::excursion($excursion, $locale, true) + [
            'reviews' => $this->reviews->summary(['excursion' => $excursion]) + ['latest' => $this->latest(['excursion' => $excursion->getId()])],
            'departures' => array_map(static fn (Departure $d) => Presenter::departure($d), $departures),
        ]));
    }

    #[Route('/properties/{slug}/reviews', methods: ['GET'], requirements: ['slug' => '[a-z0-9-]{3,120}'])]
    public function propertyReviews(Request $request, string $slug): JsonResponse
    {
        $this->limit($request);
        $property = $this->em->getRepository(Property::class)->findOneBy(['slug' => $slug, 'status' => PublicationStatus::Published]);
        if (null === $property) {
            throw new ApiException(404, 'Property not found.');
        }
        $page = Query::int($request, 'page', 1, 1, 200);

        return $this->cached(new JsonResponse(['items' => $this->latest(['property' => $property->getId()], 10, ($page - 1) * 10), 'page' => $page]));
    }

    /**
     * @param array<string, \Symfony\Component\Uid\Uuid> $scope
     *
     * @return list<array<string, mixed>>
     */
    private function latest(array $scope, int $limit = 5, int $offset = 0): array
    {
        $qb = $this->em->createQueryBuilder()->select('r')->from(Review::class, 'r')
            ->where('r.status = :published')->setParameter('published', Review::PUBLISHED)
            ->orderBy('r.createdAt', 'DESC')->setFirstResult($offset)->setMaxResults($limit);
        foreach ($scope as $field => $id) {
            $qb->andWhere("r.$field = :$field")->setParameter($field, $id, 'uuid');
        }

        /** @var list<Review> $reviews */
        $reviews = $qb->getQuery()->getResult();

        return array_map(static fn (Review $r) => Presenter::review($r), $reviews);
    }

    /** @return array{0: ?\DateTimeImmutable, 1: ?\DateTimeImmutable} */
    private function dates(Request $request): array
    {
        $from = Query::date($request, 'checkIn');
        $to = Query::date($request, 'checkOut');
        if ((null === $from) !== (null === $to)) {
            throw new ApiException(400, 'Give both checkIn and checkOut, or neither.');
        }
        if (null !== $from && null !== $to) {
            $nights = (int) $from->diff($to)->days;
            if ($to <= $from || $nights > BookingService::MAX_NIGHTS) {
                throw new ApiException(400, \sprintf('The stay must last between 1 and %d nights.', BookingService::MAX_NIGHTS));
            }
            if ($from < $this->bookings->today()) {
                throw new ApiException(400, 'The arrival date is in the past.');
            }
        }

        return [$from, $to];
    }

    private function limit(Request $request): void
    {
        $limit = $this->searchLimiter->create($request->getClientIp() ?? 'unknown')->consume();
        if (!$limit->isAccepted()) {
            throw new ApiException(429, 'Too many requests, please slow down.', [], ['Retry-After' => (string) max(1, $limit->getRetryAfter()->getTimestamp() - time())]);
        }
    }

    /** Availability changes every minute: browsers and CDNs may cache only briefly. */
    private function cached(JsonResponse $response): JsonResponse
    {
        $response->headers->set('Cache-Control', 'public, max-age=30');

        return $response;
    }
}

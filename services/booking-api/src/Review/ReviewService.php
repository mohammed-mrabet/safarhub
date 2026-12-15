<?php

declare(strict_types=1);

namespace App\Review;

use App\Domain\BookingStatus;
use App\Entity\Booking;
use App\Entity\Review;
use App\Http\ApiException;
use App\Outbox\EventRecorder;
use App\Repository\ReviewRepository;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\Clock\ClockInterface;

final class ReviewService
{
    /** A review can be written up to this many days after the end of the stay or excursion. */
    public const WINDOW_DAYS = 60;

    public function __construct(
        private readonly EntityManagerInterface $em,
        private readonly ReviewRepository $reviews,
        private readonly EventRecorder $events,
        private readonly ClockInterface $clock,
    ) {
    }

    /** Whether the traveller can still review this booking (ignoring an existing review). */
    public function isOpenForReview(Booking $booking): bool
    {
        $end = $booking->getCheckOut() ?? $booking->getStartsAt();

        return BookingStatus::COMPLETED === $booking->getStatus() && $this->clock->now() <= $end->modify('+'.self::WINDOW_DAYS.' days');
    }

    /**
     * The traveller's reviews, by booking id.
     *
     * @return array<string, Review>
     */
    public function byBookingFor(string $customerId): array
    {
        /** @var list<Review> $reviews */
        $reviews = $this->reviews->createQueryBuilder('r')->addSelect('b')->join('r.booking', 'b')
            ->where('b.customerId = :c')->setParameter('c', $customerId)->getQuery()->getResult();
        $out = [];
        foreach ($reviews as $review) {
            $out[$review->getBooking()->getId()->toRfc4122()] = $review;
        }

        return $out;
    }

    public function submit(Booking $booking, int $rating, string $comment, string $locale): Review
    {
        if (BookingStatus::COMPLETED !== $booking->getStatus()) {
            throw new ApiException(409, 'Reviews open once the stay or excursion is over.');
        }
        $end = $booking->getCheckOut() ?? $booking->getStartsAt();
        if ($this->clock->now() > $end->modify('+'.self::WINDOW_DAYS.' days')) {
            throw new ApiException(409, \sprintf('Reviews can be written up to %d days after the end.', self::WINDOW_DAYS));
        }
        if (null !== $this->reviews->findOneBy(['booking' => $booking])) {
            throw new ApiException(409, 'This booking was already reviewed.');
        }
        $review = new Review(
            $booking, $booking->getProperty(), $booking->getDeparture()?->getExcursion(), $booking->getOrgId(),
            Review::publicName($booking->getGuestName()), $rating, $comment, $locale, $this->clock->now(),
        );
        $this->em->persist($review);
        $this->events->reviewSubmitted($review);
        $this->em->flush();

        return $review;
    }

    /**
     * Stores the automatic analysis. Only known aspects and bounded scores are
     * kept: the analysis service is trusted, but its output is still validated.
     *
     * @param array<string, mixed> $input
     */
    public function saveAnalysis(Review $review, array $input): void
    {
        $score = static fn ($v) => \is_int($v) || \is_float($v) ? max(-1.0, min(1.0, round((float) $v, 3))) : null;
        $sentiment = $score($input['sentiment'] ?? null);
        $label = $input['label'] ?? null;
        if (null === $sentiment || !\in_array($label, ['positive', 'neutral', 'negative', 'mixed'], true)) {
            throw new ApiException(422, 'Invalid analysis.');
        }
        $aspects = [];
        $evidence = [];
        foreach ((array) ($input['aspects'] ?? []) as $aspect => $value) {
            if (\in_array($aspect, Review::ASPECTS, true) && null !== ($s = $score($value))) {
                $aspects[$aspect] = $s;
                $words = $input['evidence'][$aspect] ?? [];
                $evidence[$aspect] = \is_array($words) ? \array_slice(array_values(array_filter($words, static fn ($w) => \is_string($w) && mb_strlen($w) <= 40)), 0, 5) : [];
            }
        }
        $review->setAnalysis([
            'sentiment' => $sentiment,
            'label' => $label,
            'aspects' => $aspects,
            'evidence' => $evidence,
            'language' => \is_string($input['language'] ?? null) ? mb_substr($input['language'], 0, 5) : null,
            'model' => \is_string($input['model'] ?? null) ? mb_substr($input['model'], 0, 40) : null,
        ], $this->clock->now());
        $this->em->flush();
    }

    /**
     * Rating and themes of the published reviews of a property or an excursion.
     *
     * @param array{property?: \App\Entity\Property, excursion?: \App\Entity\Excursion, orgId?: string} $scope
     *
     * @return array{count: int, average: float|null, aspects: array<string, array{positive: int, negative: int, score: float|null}>}
     */
    public function summary(array $scope): array
    {
        $qb = $this->reviews->createQueryBuilder('r')->where('r.status = :published')->setParameter('published', Review::PUBLISHED);
        if (isset($scope['property'])) {
            $qb->andWhere('r.property = :p')->setParameter('p', $scope['property']->getId(), 'uuid');
        }
        if (isset($scope['excursion'])) {
            $qb->andWhere('r.excursion = :e')->setParameter('e', $scope['excursion']->getId(), 'uuid');
        }
        if (isset($scope['orgId'])) {
            $qb->andWhere('r.orgId = :org')->setParameter('org', $scope['orgId']);
        }
        /** @var list<Review> $all */
        $all = $qb->getQuery()->getResult();
        $aspects = [];
        foreach ($all as $review) {
            foreach ($review->getAnalysis()['aspects'] ?? [] as $aspect => $s) {
                $aspects[$aspect] ??= ['positive' => 0, 'negative' => 0, 'sum' => 0.0, 'n' => 0];
                if ($s > 0.15) {
                    ++$aspects[$aspect]['positive'];
                } elseif ($s < -0.15) {
                    ++$aspects[$aspect]['negative'];
                }
                $aspects[$aspect]['sum'] += $s;
                ++$aspects[$aspect]['n'];
            }
        }
        $out = [];
        foreach ($aspects as $aspect => $a) {
            $out[$aspect] = ['positive' => $a['positive'], 'negative' => $a['negative'], 'score' => round($a['sum'] / $a['n'], 2)];
        }
        uasort($out, static fn ($x, $y) => ($y['positive'] + $y['negative']) <=> ($x['positive'] + $x['negative']));
        $count = \count($all);

        return [
            'count' => $count,
            'average' => $count > 0 ? round(array_sum(array_map(static fn (Review $r) => $r->getRating(), $all)) / $count, 1) : null,
            'aspects' => $out,
        ];
    }
}

<?php

declare(strict_types=1);

namespace App\Controller\Partner;

use App\Entity\Review;
use App\Http\ApiException;
use App\Http\Pagination;
use App\Http\Presenter;
use App\Http\Query;
use App\Repository\ReviewRepository;
use App\Review\ReviewService;
use App\Security\ApiUser;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\Clock\ClockInterface;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Uid\Uuid;

/** Extranet: the reviews of a partner's properties and excursions, with their analysis. */
#[Route('/api/partner/reviews')]
final class ReviewController
{
    public function __construct(
        private readonly ReviewRepository $reviews,
        private readonly ReviewService $service,
        private readonly PartnerAccess $access,
        private readonly EntityManagerInterface $em,
        private readonly ClockInterface $clock,
    ) {
    }

    #[Route('', methods: ['GET'])]
    public function list(Request $request, #[CurrentUser] ApiUser $user): JsonResponse
    {
        $page = Query::int($request, 'page', 1, 1, 1000);
        $size = 20;
        $qb = $this->reviews->createQueryBuilder('r')->join('r.booking', 'b')->addSelect('b')->orderBy('r.createdAt', 'DESC');
        if (!$user->isAdmin()) {
            $qb->andWhere('r.orgId = :org')->setParameter('org', (string) $user->getOrg());
        }
        $propertyId = Query::string($request, 'propertyId', 36);
        if (null !== $propertyId) {
            $qb->andWhere('r.property = :p')->setParameter('p', $this->access->property($propertyId, $user)->getId(), 'uuid');
        }
        $sentiment = Query::string($request, 'sentiment', 10);
        $total = (int) (clone $qb)->select('COUNT(r.id)')->resetDQLPart('orderBy')->getQuery()->getSingleScalarResult();
        /** @var list<Review> $items */
        $items = $qb->setFirstResult(($page - 1) * $size)->setMaxResults($size)->getQuery()->getResult();
        if (\in_array($sentiment, ['positive', 'negative', 'mixed', 'neutral'], true)) {
            $items = array_values(array_filter($items, static fn (Review $r) => ($r->getAnalysis()['label'] ?? null) === $sentiment));
        }

        return Pagination::response(array_map(static fn (Review $r) => Presenter::review($r, true), $items), $total, $page, $size);
    }

    /** What travellers praise and what they complain about, per theme. */
    #[Route('/insights', methods: ['GET'])]
    public function insights(Request $request, #[CurrentUser] ApiUser $user): JsonResponse
    {
        $propertyId = Query::string($request, 'propertyId', 36);
        $scope = null !== $propertyId ? ['property' => $this->access->property($propertyId, $user)] : ($user->isAdmin() ? [] : ['orgId' => (string) $user->getOrg()]);

        return new JsonResponse($this->service->summary($scope));
    }

    #[Route('/{id}/reply', methods: ['POST'])]
    public function reply(string $id, Request $request, #[CurrentUser] ApiUser $user): JsonResponse
    {
        $review = $this->find($id, $user);
        $text = trim((string) ($request->toArray()['reply'] ?? ''));
        if ('' === $text || mb_strlen($text) > 1000) {
            throw new ApiException(422, 'Invalid reply.', ['reply' => ['Between 1 and 1000 characters.']]);
        }
        $review->reply($text, $this->clock->now());
        $this->em->flush();

        return new JsonResponse(Presenter::review($review, true));
    }

    /** Moderation (platform team only): a partner cannot hide a bad review. */
    #[Route('/{id}/status', methods: ['POST'])]
    public function status(string $id, Request $request, #[CurrentUser] ApiUser $user): JsonResponse
    {
        if (!$user->isAdmin()) {
            throw new ApiException(403, 'Only the platform team moderates reviews.');
        }
        $review = $this->find($id, $user);
        $status = (string) ($request->toArray()['status'] ?? '');
        if (!\in_array($status, [Review::PUBLISHED, Review::HIDDEN], true)) {
            throw new ApiException(422, 'Unknown status.');
        }
        $review->setStatus($status);
        $this->em->flush();

        return new JsonResponse(Presenter::review($review, true));
    }

    private function find(string $id, ApiUser $user): Review
    {
        $r = Uuid::isValid($id) ? $this->reviews->find($id) : null;

        return null !== $r && $user->canManage($r->getOrgId()) ? $r : throw new ApiException(404, 'Review not found.');
    }
}

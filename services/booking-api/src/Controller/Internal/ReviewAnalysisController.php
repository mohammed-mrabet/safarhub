<?php

declare(strict_types=1);

namespace App\Controller\Internal;

use App\Http\ApiException;
use App\Repository\ReviewRepository;
use App\Review\ReviewService;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Uid\Uuid;

/** Machine-to-machine: the review-analysis service stores its result. */
final class ReviewAnalysisController
{
    public function __construct(
        private readonly ReviewRepository $reviews,
        private readonly ReviewService $service,
    ) {
    }

    #[Route('/api/internal/reviews/{id}/analysis', methods: ['PUT'])]
    public function __invoke(string $id, Request $request): JsonResponse
    {
        $review = Uuid::isValid($id) ? $this->reviews->find($id) : null;
        if (null === $review) {
            throw new ApiException(404, 'Review not found.');
        }
        try {
            $input = $request->toArray();
        } catch (\Throwable) {
            throw new ApiException(400, 'JSON body expected.');
        }
        $this->service->saveAnalysis($review, $input);

        return new JsonResponse(null, 204);
    }
}

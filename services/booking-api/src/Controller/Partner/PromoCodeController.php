<?php

declare(strict_types=1);

namespace App\Controller\Partner;

use App\Dto\PromoCodeInput;
use App\Entity\PromoCode;
use App\Http\ApiException;
use App\Http\Presenter;
use App\Repository\PromoCodeRepository;
use App\Security\ApiUser;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpKernel\Attribute\MapRequestPayload;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Uid\Uuid;

#[Route('/api/partner/promo-codes')]
final class PromoCodeController
{
    public function __construct(
        private readonly PromoCodeRepository $codes,
        private readonly EntityManagerInterface $em,
    ) {
    }

    #[Route('', methods: ['GET'])]
    public function list(#[CurrentUser] ApiUser $user): JsonResponse
    {
        $criteria = $user->isAdmin() ? [] : ['orgId' => (string) $user->getOrg()];

        return new JsonResponse(['items' => array_map(Presenter::promoCode(...), $this->codes->findBy($criteria, ['validUntil' => 'DESC']))]);
    }

    #[Route('', methods: ['POST'])]
    public function create(#[CurrentUser] ApiUser $user, #[MapRequestPayload] PromoCodeInput $in): JsonResponse
    {
        $from = new \DateTimeImmutable($in->validFrom);
        $until = new \DateTimeImmutable($in->validUntil);
        if ($until < $from) {
            throw new ApiException(422, 'Invalid period.', ['validUntil' => ['Must be after validFrom.']]);
        }
        // A partner's code only works on its own properties; only admins create platform-wide codes.
        $org = $user->isAdmin() ? $in->orgId : ($user->getOrg() ?? throw new ApiException(403, 'Your account is not linked to a partner organisation.'));
        if (null !== $this->codes->findOneBy(['code' => PromoCode::normalize($in->code)])) {
            throw new ApiException(409, 'This code already exists.');
        }
        $code = new PromoCode($in->code, $org, $in->percentOff, $from, $until, $in->maxRedemptions, $in->minNights);
        $this->em->persist($code);
        $this->em->flush();

        return new JsonResponse(Presenter::promoCode($code), 201);
    }

    #[Route('/{id}/deactivate', methods: ['POST'])]
    public function deactivate(string $id, #[CurrentUser] ApiUser $user): JsonResponse
    {
        $code = Uuid::isValid($id) ? $this->codes->find($id) : null;
        if (null === $code || !($user->isAdmin() || (null !== $code->getOrgId() && $user->canManage($code->getOrgId())))) {
            throw new ApiException(404, 'Promo code not found.');
        }
        $code->deactivate();
        $this->em->flush();

        return new JsonResponse(Presenter::promoCode($code));
    }
}

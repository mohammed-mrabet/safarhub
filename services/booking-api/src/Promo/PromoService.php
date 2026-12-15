<?php

declare(strict_types=1);

namespace App\Promo;

use App\Entity\Booking;
use App\Entity\PromoCode;
use App\Entity\PromoRedemption;
use App\Http\ApiException;
use App\Repository\PromoCodeRepository;
use Doctrine\DBAL\ParameterType;
use Doctrine\ORM\EntityManagerInterface;

/**
 * Applies and releases promo codes. Callers run inside the booking transaction,
 * so a failed code rolls the whole hold back.
 *
 * Every refusal gives the same message: a traveller cannot tell a code that
 * does not exist from one that expired or belongs to another hotel.
 */
final class PromoService
{
    public const INVALID = 'This promo code is not valid for this booking.';

    public function __construct(
        private readonly EntityManagerInterface $em,
        private readonly PromoCodeRepository $codes,
    ) {
    }

    /** Applies the code to a booking being created (already persisted, not flushed). */
    public function redeem(Booking $booking, string $typed, int $nights, \DateTimeImmutable $today): void
    {
        $code = $this->codes->findOneBy(['code' => PromoCode::normalize($typed)]);
        $valid = null !== $code
            && $code->isActive()
            && $code->getValidFrom() <= $today && $today <= $code->getValidUntil()
            && (null === $code->getOrgId() || $code->getOrgId() === $booking->getOrgId())
            && $nights >= $code->getMinNights();
        if (!$valid || $this->alreadyUsedBy($code, $booking->getCustomerId())) {
            throw new ApiException(422, self::INVALID, ['promoCode' => [self::INVALID]]);
        }
        // Same pattern as the inventory: the limit holds under concurrency.
        $updated = $this->em->getConnection()->executeStatement(
            'UPDATE promo_code SET redemptions = redemptions + 1 WHERE id = :id AND active = :active AND redemptions < max_redemptions',
            ['id' => $code->getId(), 'active' => true],
            ['id' => 'uuid', 'active' => ParameterType::BOOLEAN],
        );
        if (1 !== $updated) {
            throw new ApiException(422, self::INVALID, ['promoCode' => [self::INVALID]]);
        }
        $booking->applyDiscount($code->getCode(), $code->discountOn($booking->getSubtotal()));
        $this->em->persist(new PromoRedemption($code, $booking->getCustomerId(), $booking, $today));
    }

    /** Gives the use back when an unpaid booking expires or is abandoned. */
    public function release(Booking $booking): void
    {
        $redemption = $this->em->getRepository(PromoRedemption::class)->findOneBy(['booking' => $booking]);
        if (null === $redemption) {
            return;
        }
        $this->em->getConnection()->executeStatement(
            'UPDATE promo_code SET redemptions = redemptions - 1 WHERE id = :id AND redemptions > 0',
            ['id' => $redemption->getPromoCode()->getId()],
            ['id' => 'uuid'],
        );
        $this->em->remove($redemption);
    }

    private function alreadyUsedBy(?PromoCode $code, string $customerId): bool
    {
        return null !== $code && null !== $this->em->getRepository(PromoRedemption::class)->findOneBy(['promoCode' => $code, 'customerId' => $customerId]);
    }
}

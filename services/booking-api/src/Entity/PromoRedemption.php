<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;
use Symfony\Component\Uid\Uuid;

/** One use of a code by one traveller: the unique key makes "once per traveller" a database rule. */
#[ORM\Entity]
#[ORM\Table(name: 'promo_redemption')]
#[ORM\UniqueConstraint(name: 'uniq_promo_customer', columns: ['promo_code_id', 'customer_id'])]
class PromoRedemption
{
    #[ORM\Id]
    #[ORM\Column(type: 'uuid')]
    private Uuid $id;

    public function __construct(
        #[ORM\ManyToOne(targetEntity: PromoCode::class)]
        #[ORM\JoinColumn(nullable: false, onDelete: 'CASCADE')]
        private PromoCode $promoCode,
        #[ORM\Column(length: 64)]
        private string $customerId,
        #[ORM\OneToOne(targetEntity: Booking::class)]
        #[ORM\JoinColumn(nullable: false, unique: true, onDelete: 'CASCADE')]
        private Booking $booking,
        #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
        private \DateTimeImmutable $createdAt,
    ) {
        $this->id = Uuid::v7();
    }

    public function getPromoCode(): PromoCode
    {
        return $this->promoCode;
    }

    public function getBooking(): Booking
    {
        return $this->booking;
    }

    public function getCreatedAt(): \DateTimeImmutable
    {
        return $this->createdAt;
    }
}

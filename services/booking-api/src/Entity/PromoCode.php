<?php

declare(strict_types=1);

namespace App\Entity;

use App\Repository\PromoCodeRepository;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;
use Symfony\Component\Uid\Uuid;

/**
 * A percentage off the accommodation or excursion price, created by a partner
 * for its own properties (or by the platform for everyone). Redemptions are
 * counted with a conditional SQL update, like inventory: the limit holds even
 * when many travellers use the code at the same moment.
 */
#[ORM\Entity(repositoryClass: PromoCodeRepository::class)]
#[ORM\Table(name: 'promo_code')]
#[ORM\UniqueConstraint(name: 'uniq_promo_code', columns: ['code'])]
class PromoCode
{
    #[ORM\Id]
    #[ORM\Column(type: 'uuid')]
    private Uuid $id;

    #[ORM\Column]
    private int $redemptions = 0;

    #[ORM\Column]
    private bool $active = true;

    public function __construct(
        /** Upper case, letters and digits. */
        #[ORM\Column(length: 32)]
        private string $code,
        /** Null: valid on every partner (platform promotion, admins only). */
        #[ORM\Column(length: 64, nullable: true)]
        private ?string $orgId,
        #[ORM\Column(type: Types::SMALLINT)]
        private int $percentOff,
        #[ORM\Column(type: Types::DATE_IMMUTABLE)]
        private \DateTimeImmutable $validFrom,
        #[ORM\Column(type: Types::DATE_IMMUTABLE)]
        private \DateTimeImmutable $validUntil,
        #[ORM\Column]
        private int $maxRedemptions,
        #[ORM\Column(type: Types::SMALLINT)]
        private int $minNights = 1,
    ) {
        $this->id = Uuid::v7();
        $this->code = self::normalize($code);
    }

    public static function normalize(string $code): string
    {
        return strtoupper(trim($code));
    }

    public function deactivate(): void
    {
        $this->active = false;
    }

    public function discountOn(int $amount): int
    {
        return intdiv($amount * $this->percentOff, 100);
    }

    public function getId(): Uuid
    {
        return $this->id;
    }

    public function getCode(): string
    {
        return $this->code;
    }

    public function getOrgId(): ?string
    {
        return $this->orgId;
    }

    public function getPercentOff(): int
    {
        return $this->percentOff;
    }

    public function getValidFrom(): \DateTimeImmutable
    {
        return $this->validFrom;
    }

    public function getValidUntil(): \DateTimeImmutable
    {
        return $this->validUntil;
    }

    public function getMaxRedemptions(): int
    {
        return $this->maxRedemptions;
    }

    public function getRedemptions(): int
    {
        return $this->redemptions;
    }

    public function getMinNights(): int
    {
        return $this->minNights;
    }

    public function isActive(): bool
    {
        return $this->active;
    }
}

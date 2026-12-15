<?php

declare(strict_types=1);

namespace App\Entity;

use App\Domain\BookingKind;
use App\Domain\BookingStatus;
use App\Domain\CancellationPolicy;
use App\Repository\BookingRepository;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;
use Symfony\Component\Uid\Uuid;

/**
 * A reservation of a stay (room type, dates, units) or of seats on an excursion
 * departure. Prices are computed on the server and frozen here at booking time.
 * Amounts are integers in centimes of MAD: no floating-point money.
 */
#[ORM\Entity(repositoryClass: BookingRepository::class)]
#[ORM\Table(name: 'booking')]
#[ORM\Index(name: 'idx_booking_customer', columns: ['customer_id', 'created_at'])]
#[ORM\Index(name: 'idx_booking_org', columns: ['org_id', 'status'])]
#[ORM\Index(name: 'idx_booking_hold', columns: ['status', 'hold_expires_at'])]
class Booking
{
    #[ORM\Id]
    #[ORM\Column(type: 'uuid')]
    private Uuid $id;

    /** Short code given to the traveller, e.g. SH-7K2M9QXA. */
    #[ORM\Column(length: 12, unique: true)]
    private string $reference;

    #[ORM\Column(length: 20)]
    private string $status = BookingStatus::HELD;

    #[ORM\Version]
    #[ORM\Column(type: Types::INTEGER)]
    private int $version = 1;

    #[ORM\ManyToOne(targetEntity: Property::class)]
    private ?Property $property = null;

    #[ORM\ManyToOne(targetEntity: RoomType::class)]
    private ?RoomType $roomType = null;

    #[ORM\Column(type: Types::DATE_IMMUTABLE, nullable: true)]
    private ?\DateTimeImmutable $checkIn = null;

    #[ORM\Column(type: Types::DATE_IMMUTABLE, nullable: true)]
    private ?\DateTimeImmutable $checkOut = null;

    #[ORM\ManyToOne(targetEntity: Departure::class)]
    private ?Departure $departure = null;

    #[ORM\Column(length: 64, nullable: true)]
    private ?string $paymentId = null;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE, nullable: true)]
    private ?\DateTimeImmutable $paidAt = null;

    #[ORM\Column(nullable: true)]
    private ?int $refundAmount = null;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE, nullable: true)]
    private ?\DateTimeImmutable $cancelledAt = null;

    #[ORM\Column(length: 300, nullable: true)]
    private ?string $cancelReason = null;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
    private \DateTimeImmutable $updatedAt;

    /** Promotion applied at booking time (the code as typed, and the amount taken off the subtotal). */
    #[ORM\Column(length: 32, nullable: true)]
    private ?string $promoCode = null;

    #[ORM\Column(options: ['default' => 0])]
    private int $discount = 0;

    /** Set when the traveller's personal data was erased (GDPR); amounts are kept for accounting. */
    #[ORM\Column(type: Types::DATETIME_IMMUTABLE, nullable: true)]
    private ?\DateTimeImmutable $anonymizedAt = null;

    /** Language of the traveller (fr, en, ar): e-mails are sent in it. */
    #[ORM\Column(length: 2)]
    private string $locale = 'fr';

    /**
     * @param array<string, mixed> $priceBreakdown e.g. nightly prices, tax lines
     */
    private function __construct(
        #[ORM\Column(length: 12, enumType: BookingKind::class)]
        private BookingKind $kind,
        #[ORM\Column(length: 64)]
        private string $orgId,
        #[ORM\Column(length: 64)]
        private string $customerId,
        #[ORM\Column(length: 120)]
        private string $guestName,
        #[ORM\Column(length: 254)]
        private string $guestEmail,
        #[ORM\Column(length: 30, nullable: true)]
        private ?string $guestPhone,
        #[ORM\Column(type: Types::SMALLINT)]
        private int $units,
        #[ORM\Column(type: Types::SMALLINT)]
        private int $adults,
        #[ORM\Column(type: Types::SMALLINT)]
        private int $children,
        #[ORM\Column]
        private int $subtotal,
        #[ORM\Column]
        private int $touristTax,
        #[ORM\Column]
        private int $total,
        #[ORM\Column(type: Types::JSON)]
        private array $priceBreakdown,
        #[ORM\Column(length: 20, enumType: CancellationPolicy::class)]
        private CancellationPolicy $cancellationPolicy,
        /** When the stay or excursion starts (UTC): the reference for the cancellation policy. */
        #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
        private \DateTimeImmutable $startsAt,
        #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
        private \DateTimeImmutable $holdExpiresAt,
        #[ORM\Column(length: 500, nullable: true)]
        private ?string $specialRequests,
        #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
        private \DateTimeImmutable $createdAt,
    ) {
        $this->id = Uuid::v7();
        $this->reference = self::newReference();
        $this->updatedAt = $createdAt;
    }

    /** @param array<string, mixed> $breakdown */
    public static function stay(RoomType $roomType, \DateTimeImmutable $checkIn, \DateTimeImmutable $checkOut, int $units, int $adults, int $children, Guest $guest, int $subtotal, int $touristTax, array $breakdown, \DateTimeImmutable $startsAt, \DateTimeImmutable $holdExpiresAt, ?string $requests, \DateTimeImmutable $now): self
    {
        $property = $roomType->getProperty();
        $b = new self(BookingKind::Stay, $property->getOrgId(), $guest->customerId, $guest->name, $guest->email, $guest->phone, $units, $adults, $children, $subtotal, $touristTax, $subtotal + $touristTax, $breakdown, $property->getCancellationPolicy(), $startsAt, $holdExpiresAt, $requests, $now);
        $b->property = $property;
        $b->roomType = $roomType;
        $b->checkIn = $checkIn;
        $b->checkOut = $checkOut;

        return $b;
    }

    /** @param array<string, mixed> $breakdown */
    public static function excursion(Departure $departure, int $adults, int $children, Guest $guest, int $subtotal, array $breakdown, \DateTimeImmutable $holdExpiresAt, ?string $requests, \DateTimeImmutable $now): self
    {
        $excursion = $departure->getExcursion();
        $b = new self(BookingKind::Excursion, $excursion->getOrgId(), $guest->customerId, $guest->name, $guest->email, $guest->phone, $adults + $children, $adults, $children, $subtotal, 0, $subtotal, $breakdown, $excursion->getCancellationPolicy(), $departure->getStartsAt(), $holdExpiresAt, $requests, $now);
        $b->departure = $departure;

        return $b;
    }

    /** 8 characters from an alphabet without look-alikes (no 0/O, 1/I/L): ~1.1e12 codes. */
    private static function newReference(): string
    {
        $alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
        $code = '';
        foreach (str_split(random_bytes(8)) as $byte) {
            $code .= $alphabet[\ord($byte) % \strlen($alphabet)];
        }

        return 'SH-'.$code;
    }

    /** Used by the workflow's marking store. */
    public function setStatus(string $status): void
    {
        $this->status = $status;
    }

    public function markPaid(string $paymentId, \DateTimeImmutable $at): void
    {
        $this->paymentId = $paymentId;
        $this->paidAt = $at;
        $this->updatedAt = $at;
    }

    public function markCancelled(\DateTimeImmutable $at, int $refundAmount, string $reason): void
    {
        $this->cancelledAt = $at;
        $this->refundAmount = $refundAmount;
        $this->cancelReason = mb_substr($reason, 0, 300);
        $this->updatedAt = $at;
    }

    /** Discount on the accommodation or excursion price only (never on the tourist tax). */
    public function applyDiscount(string $code, int $amount): void
    {
        $amount = max(0, min($amount, $this->subtotal));
        $this->promoCode = $code;
        $this->discount = $amount;
        $this->total = $this->subtotal - $amount + $this->touristTax;
    }

    public function getPromoCode(): ?string
    {
        return $this->promoCode;
    }

    public function getDiscount(): int
    {
        return $this->discount;
    }

    /** GDPR erasure: who travelled is forgotten, what was sold and paid stays (accounting duty). */
    public function anonymize(\DateTimeImmutable $at): void
    {
        $this->guestName = 'Voyageur anonymisé';
        $this->guestEmail = 'anonymized+'.substr($this->id->toRfc4122(), 0, 8).'@invalid.example';
        $this->guestPhone = null;
        $this->specialRequests = null;
        $this->anonymizedAt = $at;
        $this->updatedAt = $at;
    }

    public function isAnonymized(): bool
    {
        return null !== $this->anonymizedAt;
    }

    public function setLocale(string $locale): void
    {
        $this->locale = \in_array($locale, ['fr', 'en', 'ar'], true) ? $locale : 'fr';
    }

    public function getLocale(): string
    {
        return $this->locale;
    }

    public function touch(\DateTimeImmutable $at): void
    {
        $this->updatedAt = $at;
    }

    public function getId(): Uuid
    {
        return $this->id;
    }

    public function getReference(): string
    {
        return $this->reference;
    }

    public function getKind(): BookingKind
    {
        return $this->kind;
    }

    public function isStay(): bool
    {
        return BookingKind::Stay === $this->kind;
    }

    public function getStatus(): string
    {
        return $this->status;
    }

    public function getVersion(): int
    {
        return $this->version;
    }

    public function getOrgId(): string
    {
        return $this->orgId;
    }

    public function getCustomerId(): string
    {
        return $this->customerId;
    }

    public function getGuestName(): string
    {
        return $this->guestName;
    }

    public function getGuestEmail(): string
    {
        return $this->guestEmail;
    }

    public function getGuestPhone(): ?string
    {
        return $this->guestPhone;
    }

    public function getProperty(): ?Property
    {
        return $this->property;
    }

    public function getRoomType(): ?RoomType
    {
        return $this->roomType;
    }

    public function getCheckIn(): ?\DateTimeImmutable
    {
        return $this->checkIn;
    }

    public function getCheckOut(): ?\DateTimeImmutable
    {
        return $this->checkOut;
    }

    public function nights(): int
    {
        return null === $this->checkIn || null === $this->checkOut ? 0 : (int) $this->checkIn->diff($this->checkOut)->days;
    }

    public function getDeparture(): ?Departure
    {
        return $this->departure;
    }

    public function getUnits(): int
    {
        return $this->units;
    }

    public function getAdults(): int
    {
        return $this->adults;
    }

    public function getChildren(): int
    {
        return $this->children;
    }

    public function getSubtotal(): int
    {
        return $this->subtotal;
    }

    public function getTouristTax(): int
    {
        return $this->touristTax;
    }

    public function getTotal(): int
    {
        return $this->total;
    }

    /** @return array<string, mixed> */
    public function getPriceBreakdown(): array
    {
        return $this->priceBreakdown;
    }

    public function getCancellationPolicy(): CancellationPolicy
    {
        return $this->cancellationPolicy;
    }

    public function getStartsAt(): \DateTimeImmutable
    {
        return $this->startsAt;
    }

    public function getHoldExpiresAt(): \DateTimeImmutable
    {
        return $this->holdExpiresAt;
    }

    public function getSpecialRequests(): ?string
    {
        return $this->specialRequests;
    }

    public function getPaymentId(): ?string
    {
        return $this->paymentId;
    }

    public function getPaidAt(): ?\DateTimeImmutable
    {
        return $this->paidAt;
    }

    public function getRefundAmount(): ?int
    {
        return $this->refundAmount;
    }

    public function getCancelledAt(): ?\DateTimeImmutable
    {
        return $this->cancelledAt;
    }

    public function getCancelReason(): ?string
    {
        return $this->cancelReason;
    }

    public function getCreatedAt(): \DateTimeImmutable
    {
        return $this->createdAt;
    }

    public function getUpdatedAt(): \DateTimeImmutable
    {
        return $this->updatedAt;
    }

    /** Name of what was booked, in the given language. */
    public function itemTitle(string $locale = 'fr'): string
    {
        if (null !== $this->roomType && null !== $this->property) {
            return $this->property->getName().' — '.($this->roomType->getName()[$locale] ?? $this->roomType->getName()['fr'] ?? '');
        }
        $title = $this->departure?->getExcursion()->getTitle() ?? [];

        return $title[$locale] ?? $title['fr'] ?? '';
    }
}

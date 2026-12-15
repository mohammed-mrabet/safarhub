<?php

declare(strict_types=1);

namespace App\Entity;

use App\Domain\CancellationPolicy;
use App\Domain\PropertyType;
use App\Domain\PublicationStatus;
use App\Repository\PropertyRepository;
use Doctrine\Common\Collections\ArrayCollection;
use Doctrine\Common\Collections\Collection;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;
use Symfony\Component\Uid\Uuid;

/** A hotel, riad, guest house or kasbah, owned by a partner organisation. */
#[ORM\Entity(repositoryClass: PropertyRepository::class)]
#[ORM\Table(name: 'property')]
#[ORM\Index(name: 'idx_property_city', columns: ['city', 'status'])]
#[ORM\Index(name: 'idx_property_org', columns: ['org_id'])]
class Property
{
    #[ORM\Id]
    #[ORM\Column(type: 'uuid')]
    private Uuid $id;

    #[ORM\Column(length: 120, unique: true)]
    private string $slug;

    #[ORM\Column(length: 20, enumType: PublicationStatus::class)]
    private PublicationStatus $status = PublicationStatus::Draft;

    /** @var Collection<int, RoomType> */
    #[ORM\OneToMany(targetEntity: RoomType::class, mappedBy: 'property')]
    #[ORM\OrderBy(['basePrice' => 'ASC'])]
    private Collection $roomTypes;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
    private \DateTimeImmutable $updatedAt;

    /**
     * @param array<string, string> $description fr/en/ar
     * @param list<string>          $amenities   codes, e.g. "pool", "wifi"
     */
    public function __construct(
        #[ORM\Column(length: 64)]
        private string $orgId,
        #[ORM\Column(length: 120)]
        private string $name,
        #[ORM\Column(length: 20, enumType: PropertyType::class)]
        private PropertyType $type,
        #[ORM\Column(length: 80)]
        private string $city,
        #[ORM\Column(length: 200)]
        private string $address,
        #[ORM\Column(type: Types::JSON)]
        private array $description,
        #[ORM\Column(type: Types::SMALLINT, nullable: true)]
        private ?int $stars,
        #[ORM\Column(type: Types::JSON)]
        private array $amenities,
        #[ORM\Column(length: 20, enumType: CancellationPolicy::class)]
        private CancellationPolicy $cancellationPolicy,
        /** Tourist tax per adult and per night, in centimes of MAD (set by the partner). */
        #[ORM\Column]
        private int $touristTaxPerAdultNight,
        #[ORM\Column(length: 5)]
        private string $checkInTime,
        #[ORM\Column(length: 5)]
        private string $checkOutTime,
        \DateTimeImmutable $now,
    ) {
        $this->id = Uuid::v7();
        $this->slug = self::slugify($name.' '.$city).'-'.strtolower(substr($this->id->toBase32(), -6));
        $this->roomTypes = new ArrayCollection();
        $this->updatedAt = $now;
    }

    /**
     * @param array<string, string> $description
     * @param list<string>          $amenities
     */
    public function update(string $name, PropertyType $type, string $city, string $address, array $description, ?int $stars, array $amenities, CancellationPolicy $policy, int $touristTax, string $checkIn, string $checkOut, \DateTimeImmutable $now): void
    {
        [$this->name, $this->type, $this->city, $this->address, $this->description, $this->stars, $this->amenities] = [$name, $type, $city, $address, $description, $stars, $amenities];
        [$this->cancellationPolicy, $this->touristTaxPerAdultNight, $this->checkInTime, $this->checkOutTime] = [$policy, $touristTax, $checkIn, $checkOut];
        $this->updatedAt = $now;
    }

    public function setStatus(PublicationStatus $status, \DateTimeImmutable $now): void
    {
        $this->status = $status;
        $this->updatedAt = $now;
    }

    public static function slugify(string $text): string
    {
        $ascii = (string) iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $text);

        return trim((string) preg_replace('/[^a-z0-9]+/', '-', strtolower($ascii)), '-');
    }

    public function getId(): Uuid
    {
        return $this->id;
    }

    public function getSlug(): string
    {
        return $this->slug;
    }

    public function getOrgId(): string
    {
        return $this->orgId;
    }

    public function getName(): string
    {
        return $this->name;
    }

    public function getType(): PropertyType
    {
        return $this->type;
    }

    public function getCity(): string
    {
        return $this->city;
    }

    public function getAddress(): string
    {
        return $this->address;
    }

    /** @return array<string, string> */
    public function getDescription(): array
    {
        return $this->description;
    }

    public function getStars(): ?int
    {
        return $this->stars;
    }

    /** @return list<string> */
    public function getAmenities(): array
    {
        return $this->amenities;
    }

    public function getCancellationPolicy(): CancellationPolicy
    {
        return $this->cancellationPolicy;
    }

    public function getTouristTaxPerAdultNight(): int
    {
        return $this->touristTaxPerAdultNight;
    }

    public function getCheckInTime(): string
    {
        return $this->checkInTime;
    }

    public function getCheckOutTime(): string
    {
        return $this->checkOutTime;
    }

    public function getStatus(): PublicationStatus
    {
        return $this->status;
    }

    public function isPublished(): bool
    {
        return PublicationStatus::Published === $this->status;
    }

    /** @return Collection<int, RoomType> */
    public function getRoomTypes(): Collection
    {
        return $this->roomTypes;
    }

    public function getUpdatedAt(): \DateTimeImmutable
    {
        return $this->updatedAt;
    }
}

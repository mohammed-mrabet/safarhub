<?php

declare(strict_types=1);

namespace App\Entity;

use App\Repository\RoomTypeRepository;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;
use Symfony\Component\Uid\Uuid;

/** A kind of room (e.g. "Suite Atlas"), with a number of identical units for sale. */
#[ORM\Entity(repositoryClass: RoomTypeRepository::class)]
#[ORM\Table(name: 'room_type')]
class RoomType
{
    #[ORM\Id]
    #[ORM\Column(type: 'uuid')]
    private Uuid $id;

    #[ORM\Column]
    private bool $active = true;

    /**
     * @param array<string, string> $name        fr/en/ar
     * @param array<string, string> $description fr/en/ar
     */
    public function __construct(
        #[ORM\ManyToOne(targetEntity: Property::class, inversedBy: 'roomTypes')]
        #[ORM\JoinColumn(nullable: false)]
        private Property $property,
        #[ORM\Column(type: Types::JSON)]
        private array $name,
        #[ORM\Column(type: Types::JSON)]
        private array $description,
        #[ORM\Column(type: Types::SMALLINT)]
        private int $maxGuests,
        /** Units of this type in the building: the default allotment of each night. */
        #[ORM\Column(type: Types::SMALLINT)]
        private int $totalUnits,
        /** Default price per night, in centimes of MAD. */
        #[ORM\Column]
        private int $basePrice,
    ) {
        $this->id = Uuid::v7();
    }

    /**
     * @param array<string, string> $name
     * @param array<string, string> $description
     */
    public function update(array $name, array $description, int $maxGuests, int $totalUnits, int $basePrice, bool $active): void
    {
        [$this->name, $this->description, $this->maxGuests, $this->totalUnits, $this->basePrice, $this->active] = [$name, $description, $maxGuests, $totalUnits, $basePrice, $active];
    }

    public function getId(): Uuid
    {
        return $this->id;
    }

    public function getProperty(): Property
    {
        return $this->property;
    }

    /** @return array<string, string> */
    public function getName(): array
    {
        return $this->name;
    }

    /** @return array<string, string> */
    public function getDescription(): array
    {
        return $this->description;
    }

    public function getMaxGuests(): int
    {
        return $this->maxGuests;
    }

    public function getTotalUnits(): int
    {
        return $this->totalUnits;
    }

    public function getBasePrice(): int
    {
        return $this->basePrice;
    }

    public function isActive(): bool
    {
        return $this->active;
    }
}

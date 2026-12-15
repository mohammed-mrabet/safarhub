<?php

declare(strict_types=1);

namespace App\Entity;

use App\Repository\RoomNightRepository;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;
use Symfony\Component\Uid\Uuid;

/**
 * Inventory of one room type for one night: how many units are for sale
 * (allotment), how many are taken (sold, including payment holds), and the price.
 *
 * `sold` only ever changes through conditional SQL updates in InventoryService
 * ("... WHERE allotment - sold >= :units"), which is what makes overbooking
 * impossible even when two travellers book the last room at the same moment.
 */
#[ORM\Entity(repositoryClass: RoomNightRepository::class)]
#[ORM\Table(name: 'room_night')]
#[ORM\UniqueConstraint(name: 'uniq_room_night', columns: ['room_type_id', 'night'])]
class RoomNight
{
    #[ORM\Id]
    #[ORM\Column(type: 'uuid')]
    private Uuid $id;

    #[ORM\Column(type: Types::SMALLINT)]
    private int $sold = 0;

    #[ORM\Column]
    private bool $closed = false;

    public function __construct(
        #[ORM\ManyToOne(targetEntity: RoomType::class)]
        #[ORM\JoinColumn(nullable: false, onDelete: 'CASCADE')]
        private RoomType $roomType,
        #[ORM\Column(type: Types::DATE_IMMUTABLE)]
        private \DateTimeImmutable $night,
        #[ORM\Column(type: Types::SMALLINT)]
        private int $allotment,
        /** Centimes of MAD. */
        #[ORM\Column]
        private int $price,
    ) {
        $this->id = Uuid::v7();
    }

    public function getRoomType(): RoomType
    {
        return $this->roomType;
    }

    public function getNight(): \DateTimeImmutable
    {
        return $this->night;
    }

    public function getAllotment(): int
    {
        return $this->allotment;
    }

    public function getSold(): int
    {
        return $this->sold;
    }

    public function getPrice(): int
    {
        return $this->price;
    }

    public function isClosed(): bool
    {
        return $this->closed;
    }

    public function available(): int
    {
        return $this->closed ? 0 : max(0, $this->allotment - $this->sold);
    }
}

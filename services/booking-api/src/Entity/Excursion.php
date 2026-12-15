<?php

declare(strict_types=1);

namespace App\Entity;

use App\Domain\CancellationPolicy;
use App\Domain\PublicationStatus;
use App\Repository\ExcursionRepository;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;
use Symfony\Component\Uid\Uuid;

/** An activity or tour (e.g. "Nuit dans le désert de Merzouga"), sold per departure. */
#[ORM\Entity(repositoryClass: ExcursionRepository::class)]
#[ORM\Table(name: 'excursion')]
#[ORM\Index(name: 'idx_excursion_city', columns: ['city', 'status'])]
class Excursion
{
    #[ORM\Id]
    #[ORM\Column(type: 'uuid')]
    private Uuid $id;

    #[ORM\Column(length: 120, unique: true)]
    private string $slug;

    #[ORM\Column(length: 20, enumType: PublicationStatus::class)]
    private PublicationStatus $status = PublicationStatus::Draft;

    /**
     * @param array<string, string> $title       fr/en/ar
     * @param array<string, string> $description fr/en/ar
     * @param list<string>          $includes    e.g. "transport", "lunch", "guide"
     */
    public function __construct(
        #[ORM\Column(length: 64)]
        private string $orgId,
        #[ORM\Column(type: Types::JSON)]
        private array $title,
        #[ORM\Column(type: Types::JSON)]
        private array $description,
        #[ORM\Column(length: 80)]
        private string $city,
        #[ORM\Column(length: 200)]
        private string $meetingPoint,
        #[ORM\Column(type: Types::SMALLINT)]
        private int $durationHours,
        #[ORM\Column(type: Types::JSON)]
        private array $includes,
        /** Centimes of MAD. */
        #[ORM\Column]
        private int $priceAdult,
        #[ORM\Column]
        private int $priceChild,
        #[ORM\Column(length: 20, enumType: CancellationPolicy::class)]
        private CancellationPolicy $cancellationPolicy,
    ) {
        $this->id = Uuid::v7();
        $this->slug = Property::slugify(($title['fr'] ?? 'excursion').' '.$city).'-'.strtolower(substr($this->id->toBase32(), -6));
    }

    /**
     * @param array<string, string> $title
     * @param array<string, string> $description
     * @param list<string>          $includes
     */
    public function update(array $title, array $description, string $city, string $meetingPoint, int $durationHours, array $includes, int $priceAdult, int $priceChild, CancellationPolicy $policy): void
    {
        [$this->title, $this->description, $this->city, $this->meetingPoint, $this->durationHours] = [$title, $description, $city, $meetingPoint, $durationHours];
        [$this->includes, $this->priceAdult, $this->priceChild, $this->cancellationPolicy] = [$includes, $priceAdult, $priceChild, $policy];
    }

    public function setStatus(PublicationStatus $status): void
    {
        $this->status = $status;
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

    /** @return array<string, string> */
    public function getTitle(): array
    {
        return $this->title;
    }

    /** @return array<string, string> */
    public function getDescription(): array
    {
        return $this->description;
    }

    public function getCity(): string
    {
        return $this->city;
    }

    public function getMeetingPoint(): string
    {
        return $this->meetingPoint;
    }

    public function getDurationHours(): int
    {
        return $this->durationHours;
    }

    /** @return list<string> */
    public function getIncludes(): array
    {
        return $this->includes;
    }

    public function getPriceAdult(): int
    {
        return $this->priceAdult;
    }

    public function getPriceChild(): int
    {
        return $this->priceChild;
    }

    public function getCancellationPolicy(): CancellationPolicy
    {
        return $this->cancellationPolicy;
    }

    public function getStatus(): PublicationStatus
    {
        return $this->status;
    }

    public function isPublished(): bool
    {
        return PublicationStatus::Published === $this->status;
    }
}

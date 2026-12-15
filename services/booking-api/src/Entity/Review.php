<?php

declare(strict_types=1);

namespace App\Entity;

use App\Repository\ReviewRepository;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;
use Symfony\Component\Uid\Uuid;

/**
 * A traveller's review, only possible after a completed stay or excursion and
 * only once per booking: every review comes from a real customer.
 */
#[ORM\Entity(repositoryClass: ReviewRepository::class)]
#[ORM\Table(name: 'review')]
#[ORM\Index(name: 'idx_review_property', columns: ['property_id', 'status', 'created_at'])]
#[ORM\Index(name: 'idx_review_org', columns: ['org_id', 'created_at'])]
class Review
{
    public const PUBLISHED = 'published';
    public const HIDDEN = 'hidden';

    /** Themes the analysis looks for (see services/reviews). */
    public const ASPECTS = ['cleanliness', 'staff', 'breakfast', 'location', 'noise', 'value', 'comfort', 'guide'];

    #[ORM\Id]
    #[ORM\Column(type: 'uuid')]
    private Uuid $id;

    #[ORM\Column(length: 10)]
    private string $status = self::PUBLISHED;

    #[ORM\Column(length: 1000, nullable: true)]
    private ?string $partnerReply = null;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE, nullable: true)]
    private ?\DateTimeImmutable $repliedAt = null;

    /**
     * Result of the automatic analysis: {sentiment: -1..1, label, aspects: {aspect: -1..1}, evidence: {aspect: [words]}}.
     *
     * @var array<string, mixed>|null
     */
    #[ORM\Column(type: Types::JSON, nullable: true)]
    private ?array $analysis = null;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE, nullable: true)]
    private ?\DateTimeImmutable $analyzedAt = null;

    public function __construct(
        #[ORM\OneToOne(targetEntity: Booking::class)]
        #[ORM\JoinColumn(nullable: false, unique: true)]
        private Booking $booking,
        #[ORM\ManyToOne(targetEntity: Property::class)]
        private ?Property $property,
        #[ORM\ManyToOne(targetEntity: Excursion::class)]
        private ?Excursion $excursion,
        #[ORM\Column(length: 64)]
        private string $orgId,
        /** Shown publicly as "Camille M.": never the full name. */
        #[ORM\Column(length: 60)]
        private string $authorName,
        #[ORM\Column(type: Types::SMALLINT)]
        private int $rating,
        #[ORM\Column(length: 2000)]
        private string $comment,
        #[ORM\Column(length: 2)]
        private string $locale,
        #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
        private \DateTimeImmutable $createdAt,
    ) {
        $this->id = Uuid::v7();
    }

    public static function publicName(string $fullName): string
    {
        $parts = preg_split('/\s+/u', trim($fullName)) ?: [];
        $first = $parts[0] ?? '';
        $last = \count($parts) > 1 ? mb_substr((string) end($parts), 0, 1).'.' : '';

        return mb_substr(trim($first.' '.$last), 0, 60) ?: 'Voyageur';
    }

    public function reply(string $text, \DateTimeImmutable $at): void
    {
        $this->partnerReply = $text;
        $this->repliedAt = $at;
    }

    public function setStatus(string $status): void
    {
        $this->status = $status;
    }

    /** @param array<string, mixed> $analysis */
    public function setAnalysis(array $analysis, \DateTimeImmutable $at): void
    {
        $this->analysis = $analysis;
        $this->analyzedAt = $at;
    }

    public function anonymize(): void
    {
        $this->authorName = 'Voyageur';
    }

    public function getId(): Uuid
    {
        return $this->id;
    }

    public function getBooking(): Booking
    {
        return $this->booking;
    }

    public function getProperty(): ?Property
    {
        return $this->property;
    }

    public function getExcursion(): ?Excursion
    {
        return $this->excursion;
    }

    public function getOrgId(): string
    {
        return $this->orgId;
    }

    public function getAuthorName(): string
    {
        return $this->authorName;
    }

    public function getRating(): int
    {
        return $this->rating;
    }

    public function getComment(): string
    {
        return $this->comment;
    }

    public function getLocale(): string
    {
        return $this->locale;
    }

    public function getStatus(): string
    {
        return $this->status;
    }

    public function getPartnerReply(): ?string
    {
        return $this->partnerReply;
    }

    public function getRepliedAt(): ?\DateTimeImmutable
    {
        return $this->repliedAt;
    }

    /** @return array<string, mixed>|null */
    public function getAnalysis(): ?array
    {
        return $this->analysis;
    }

    public function getAnalyzedAt(): ?\DateTimeImmutable
    {
        return $this->analyzedAt;
    }

    public function getCreatedAt(): \DateTimeImmutable
    {
        return $this->createdAt;
    }
}

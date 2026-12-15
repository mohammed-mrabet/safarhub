<?php

declare(strict_types=1);

namespace App\Security;

use Symfony\Component\Security\Core\User\UserInterface;

/**
 * The authenticated caller, rebuilt from a verified access token.
 * Accounts live in the gateway; this service stores no passwords.
 *
 * - CUSTOMER: a traveller, sees only their own bookings;
 * - PARTNER: a hotel, riad or tour operator, limited to its organisation (`org` claim);
 * - ADMIN: the platform team;
 * - SERVICE_PAYMENTS, SERVICE_REVIEWS: the payments and review-analysis services (machine accounts).
 */
final class ApiUser implements UserInterface
{
    public const ROLES = ['ADMIN', 'PARTNER', 'CUSTOMER', 'SERVICE_PAYMENTS', 'SERVICE_REVIEWS'];

    /** @param list<string> $roles gateway roles, e.g. ["PARTNER"] */
    public function __construct(
        private readonly string $id,
        private readonly string $email,
        private readonly array $roles,
        private readonly ?string $org = null,
        private readonly string $name = '',
    ) {
    }

    public function getUserIdentifier(): string
    {
        return '' !== $this->id ? $this->id : throw new \LogicException('Empty user id');
    }

    public function getId(): string
    {
        return $this->id;
    }

    public function getEmail(): string
    {
        return $this->email;
    }

    public function getName(): string
    {
        return $this->name;
    }

    public function getOrg(): ?string
    {
        return $this->org;
    }

    /** @return list<string> */
    public function getRoles(): array
    {
        $roles = array_map(static fn (string $r) => 'ROLE_'.$r, array_values(array_intersect($this->roles, self::ROLES)));

        return [] === $roles ? ['ROLE_NONE'] : $roles;
    }

    public function hasRole(string $role): bool
    {
        return \in_array($role, $this->roles, true);
    }

    public function isAdmin(): bool
    {
        return $this->hasRole('ADMIN');
    }

    /** Admins manage everything; a partner only what belongs to its organisation. */
    public function canManage(string $orgId): bool
    {
        return $this->isAdmin() || ($this->hasRole('PARTNER') && null !== $this->org && $this->org === $orgId);
    }

    public function eraseCredentials(): void
    {
    }
}

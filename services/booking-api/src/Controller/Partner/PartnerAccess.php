<?php

declare(strict_types=1);

namespace App\Controller\Partner;

use App\Entity\Departure;
use App\Entity\Excursion;
use App\Entity\Property;
use App\Entity\RoomType;
use App\Http\ApiException;
use App\Security\ApiUser;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\Uid\Uuid;

/**
 * Loads a partner resource and checks it belongs to the caller's organisation.
 * Someone else's resource answers 404, exactly like a missing one.
 */
final class PartnerAccess
{
    public function __construct(private readonly EntityManagerInterface $em)
    {
    }

    public function property(string $id, ApiUser $user): Property
    {
        $p = Uuid::isValid($id) ? $this->em->find(Property::class, $id) : null;

        return null !== $p && $user->canManage($p->getOrgId()) ? $p : throw new ApiException(404, 'Property not found.');
    }

    public function roomType(string $id, ApiUser $user): RoomType
    {
        $t = Uuid::isValid($id) ? $this->em->find(RoomType::class, $id) : null;

        return null !== $t && $user->canManage($t->getProperty()->getOrgId()) ? $t : throw new ApiException(404, 'Room type not found.');
    }

    public function excursion(string $id, ApiUser $user): Excursion
    {
        $e = Uuid::isValid($id) ? $this->em->find(Excursion::class, $id) : null;

        return null !== $e && $user->canManage($e->getOrgId()) ? $e : throw new ApiException(404, 'Excursion not found.');
    }

    public function departure(string $id, ApiUser $user): Departure
    {
        $d = Uuid::isValid($id) ? $this->em->find(Departure::class, $id) : null;

        return null !== $d && $user->canManage($d->getExcursion()->getOrgId()) ? $d : throw new ApiException(404, 'Departure not found.');
    }

    /** The organisation a new resource belongs to: the partner's own, or the one an admin names. */
    public static function targetOrg(ApiUser $user, ?string $requested): string
    {
        if ($user->isAdmin()) {
            return $requested ?? throw new ApiException(422, 'Choose the partner organisation.', ['orgId' => ['Required for administrators.']]);
        }

        return $user->getOrg() ?? throw new ApiException(403, 'Your account is not linked to a partner organisation.');
    }
}

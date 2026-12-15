<?php

declare(strict_types=1);

namespace App\Repository;

use App\Entity\RoomNight;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\Persistence\ManagerRegistry;

/** @extends ServiceEntityRepository<RoomNight> */
class RoomNightRepository extends ServiceEntityRepository
{
    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, RoomNight::class);
    }
}

<?php

declare(strict_types=1);

namespace App\Command;

use App\Booking\BookingService;
use App\Controller\Partner\PropertyController;
use App\Entity\RoomType;
use App\Inventory\InventoryService;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Style\SymfonyStyle;

/** Daily: keeps one year of nights open for sale for every room type. */
#[AsCommand('app:inventory:extend', 'Create inventory rows so that one year ahead is always bookable')]
final class ExtendInventoryCommand
{
    public function __construct(
        private readonly EntityManagerInterface $em,
        private readonly InventoryService $inventory,
        private readonly BookingService $bookings,
    ) {
    }

    public function __invoke(SymfonyStyle $io): int
    {
        $today = $this->bookings->today();
        $created = 0;
        foreach ($this->em->getRepository(RoomType::class)->findBy(['active' => true]) as $type) {
            $created += $this->inventory->ensureNights($type, $today, $today->modify('+'.PropertyController::INVENTORY_DAYS.' days'));
        }
        $io->writeln(\sprintf('nights created=%d', $created));

        return Command::SUCCESS;
    }
}

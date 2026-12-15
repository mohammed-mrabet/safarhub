<?php

declare(strict_types=1);

namespace App\Command;

use App\Booking\BookingService;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Attribute\Option;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Style\SymfonyStyle;

#[AsCommand('app:holds:expire', 'Release rooms and seats of unpaid bookings whose hold ran out')]
final class ExpireHoldsCommand
{
    private bool $stop = false;

    public function __construct(
        private readonly BookingService $bookings,
        private readonly EntityManagerInterface $em,
    ) {
    }

    public function __invoke(
        SymfonyStyle $io,
        #[Option('Keep running, checking every --every seconds')] bool $loop = false,
        #[Option('Seconds between checks in loop mode')] int $every = 30,
    ): int {
        if (\function_exists('pcntl_signal')) {
            pcntl_async_signals(true);
            pcntl_signal(\SIGTERM, fn () => $this->stop = true);
            pcntl_signal(\SIGINT, fn () => $this->stop = true);
        }
        do {
            $count = $this->bookings->expireHolds();
            if ($count > 0 || !$loop) {
                $io->writeln(\sprintf('expired=%d', $count));
            }
            $this->em->clear();
            for ($i = 0; $loop && !$this->stop && $i < max(1, $every); ++$i) {
                sleep(1);
            }
        } while ($loop && !$this->stop);

        return Command::SUCCESS;
    }
}

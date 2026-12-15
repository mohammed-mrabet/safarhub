<?php

declare(strict_types=1);

namespace App\Command;

use App\Outbox\OutboxRelay;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Attribute\Option;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Style\SymfonyStyle;

#[AsCommand('app:outbox:relay', 'Publish pending domain events to RabbitMQ')]
final class OutboxRelayCommand
{
    private bool $stop = false;

    public function __construct(private readonly OutboxRelay $relay)
    {
    }

    public function __invoke(
        SymfonyStyle $io,
        #[Option('Process one batch and exit')] bool $once = false,
        #[Option('Pause between empty polls, in milliseconds')] int $sleepMs = 1000,
    ): int {
        if (\function_exists('pcntl_signal')) {
            pcntl_async_signals(true);
            pcntl_signal(\SIGTERM, fn () => $this->stop = true);
            pcntl_signal(\SIGINT, fn () => $this->stop = true);
        }
        do {
            $result = $this->relay->relayBatch();
            if ($result['published'] > 0 || $result['failed'] > 0) {
                $io->writeln(sprintf('published=%d failed=%d', $result['published'], $result['failed']));
            }
            if ($once) {
                break;
            }
            if (0 === $result['published']) {
                usleep(max(100, $sleepMs) * 1000);
            }
        } while (!$this->stop);

        return Command::SUCCESS;
    }
}

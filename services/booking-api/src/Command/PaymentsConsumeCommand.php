<?php

declare(strict_types=1);

namespace App\Command;

use App\Messaging\PaymentEventHandler;
use App\Outbox\AmqpPublisher;
use Doctrine\ORM\EntityManagerInterface;
use PhpAmqpLib\Connection\AMQPConnectionConfig;
use PhpAmqpLib\Connection\AMQPConnectionFactory;
use PhpAmqpLib\Message\AMQPMessage;
use PhpAmqpLib\Wire\AMQPTable;
use Psr\Log\LoggerInterface;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Style\SymfonyStyle;
use Symfony\Component\DependencyInjection\Attribute\Autowire;

/**
 * Consumes payment events (queue `booking.payments`). A failing message is
 * retried a few times, then parked in a dead-letter queue for inspection:
 * one bad message never blocks the others.
 */
#[AsCommand('app:payments:consume', 'Confirm bookings when payments succeed (saga)')]
final class PaymentsConsumeCommand
{
    public const QUEUE = 'booking.payments';
    public const DLX = 'safarhub.events.dlx.booking';
    public const MAX_RETRIES = 5;

    private bool $stop = false;

    public function __construct(
        private readonly PaymentEventHandler $handler,
        private readonly EntityManagerInterface $em,
        private readonly LoggerInterface $logger,
        #[Autowire('%env(default::AMQP_URL)%')]
        private readonly ?string $amqpUrl,
    ) {
    }

    public function __invoke(SymfonyStyle $io): int
    {
        $parts = parse_url((string) $this->amqpUrl);
        if (false === $parts || !isset($parts['host'])) {
            $io->error('AMQP_URL is missing or invalid.');

            return Command::FAILURE;
        }
        $config = new AMQPConnectionConfig();
        $config->setHost($parts['host']);
        $config->setPort($parts['port'] ?? 5672);
        $config->setUser(urldecode($parts['user'] ?? 'guest'));
        $config->setPassword(urldecode($parts['pass'] ?? 'guest'));
        $config->setVhost(isset($parts['path']) && '/' !== $parts['path'] ? urldecode(substr($parts['path'], 1)) : '/');
        $connection = AMQPConnectionFactory::create($config);
        $channel = $connection->channel();

        $channel->exchange_declare(AmqpPublisher::EXCHANGE, 'topic', false, true, false);
        $channel->exchange_declare(self::DLX, 'fanout', false, true, false);
        $channel->queue_declare(self::QUEUE.'.dead', false, true, false, false);
        $channel->queue_bind(self::QUEUE.'.dead', self::DLX);
        $channel->queue_declare(self::QUEUE, false, true, false, false, false, new AMQPTable(['x-dead-letter-exchange' => self::DLX]));
        $channel->queue_bind(self::QUEUE, AmqpPublisher::EXCHANGE, 'payment.succeeded');
        $channel->basic_qos(0, 10, false);

        $channel->basic_consume(self::QUEUE, '', false, false, false, false, function (AMQPMessage $msg) use ($channel): void {
            try {
                $envelope = json_decode($msg->getBody(), true, 16, \JSON_THROW_ON_ERROR);
                $ok = \is_array($envelope) && $this->handler->handle($envelope);
                $ok ? $msg->ack() : $msg->nack(false); // malformed: dead-letter
            } catch (\Throwable $e) {
                $retries = (int) (($msg->get_properties()['application_headers'] ?? null)?->getNativeData()['x-safarhub-retries'] ?? 0);
                $this->logger->error('Payment event failed', ['error' => $e->getMessage(), 'retries' => $retries]);
                if ($retries < self::MAX_RETRIES) {
                    usleep(min(5000, 200 * 2 ** $retries) * 1000);
                    $channel->basic_publish(new AMQPMessage($msg->getBody(), $msg->get_properties() + [
                        'application_headers' => new AMQPTable(['x-safarhub-retries' => $retries + 1]),
                    ]), '', self::QUEUE);
                    $msg->ack();
                } else {
                    $msg->nack(false);
                }
            } finally {
                $this->em->clear(); // long-running process: no stale entities between messages
            }
        });

        if (\function_exists('pcntl_signal')) {
            pcntl_async_signals(true);
            pcntl_signal(\SIGTERM, fn () => $this->stop = true);
            pcntl_signal(\SIGINT, fn () => $this->stop = true);
        }
        $io->writeln('Waiting for payment events…');
        while (!$this->stop && $channel->is_consuming()) {
            try {
                $channel->wait(null, false, 1.0);
            } catch (\PhpAmqpLib\Exception\AMQPTimeoutException) {
            }
        }
        $channel->close();
        $connection->close();

        return Command::SUCCESS;
    }
}

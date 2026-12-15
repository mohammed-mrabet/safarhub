<?php

declare(strict_types=1);

namespace App\Outbox;

use PhpAmqpLib\Channel\AMQPChannel;
use PhpAmqpLib\Connection\AMQPConnectionConfig;
use PhpAmqpLib\Connection\AMQPConnectionFactory;
use PhpAmqpLib\Connection\AbstractConnection;
use PhpAmqpLib\Message\AMQPMessage;
use Symfony\Component\DependencyInjection\Attribute\Autowire;

/**
 * Publishes to the `safarhub.events` topic exchange with publisher confirms:
 * a message counts as published only once RabbitMQ has acknowledged it.
 */
final class AmqpPublisher implements Publisher
{
    public const EXCHANGE = 'safarhub.events';

    private ?AbstractConnection $connection = null;
    private ?AMQPChannel $channel = null;

    public function __construct(
        #[Autowire('%env(default::AMQP_URL)%')]
        private readonly ?string $amqpUrl,
    ) {
    }

    public function publish(string $routingKey, string $body, string $messageId): void
    {
        $channel = $this->channel();
        $channel->basic_publish(new AMQPMessage($body, [
            'content_type' => 'application/json',
            'delivery_mode' => AMQPMessage::DELIVERY_MODE_PERSISTENT,
            'message_id' => $messageId,
        ]), self::EXCHANGE, $routingKey, true);
        $channel->wait_for_pending_acks_returns(5.0);
    }

    public function __destruct()
    {
        try {
            $this->channel?->close();
            $this->connection?->close();
        } catch (\Throwable) {
        }
    }

    private function channel(): AMQPChannel
    {
        if (null !== $this->channel && $this->channel->is_open()) {
            return $this->channel;
        }
        if (null === $this->amqpUrl || '' === $this->amqpUrl) {
            throw new \RuntimeException('AMQP_URL is not configured.');
        }
        $parts = parse_url($this->amqpUrl);
        if (false === $parts || !isset($parts['host'])) {
            throw new \RuntimeException('AMQP_URL is invalid.');
        }
        $config = new AMQPConnectionConfig();
        $config->setHost($parts['host']);
        $config->setPort($parts['port'] ?? 5672);
        $config->setUser(urldecode($parts['user'] ?? 'guest'));
        $config->setPassword(urldecode($parts['pass'] ?? 'guest'));
        $config->setVhost(isset($parts['path']) && '/' !== $parts['path'] ? urldecode(substr($parts['path'], 1)) : '/');
        $this->connection = AMQPConnectionFactory::create($config);
        $this->channel = $this->connection->channel();
        $this->channel->confirm_select();
        $this->channel->exchange_declare(self::EXCHANGE, 'topic', false, true, false);
        $this->channel->set_nack_handler(static function (): void {
            throw new \RuntimeException('Message rejected by the broker.');
        });

        return $this->channel;
    }
}

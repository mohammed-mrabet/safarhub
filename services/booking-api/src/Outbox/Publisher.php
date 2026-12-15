<?php

declare(strict_types=1);

namespace App\Outbox;

interface Publisher
{
    /** Publishes one message; throws if the broker did not confirm it. */
    public function publish(string $routingKey, string $body, string $messageId): void;
}

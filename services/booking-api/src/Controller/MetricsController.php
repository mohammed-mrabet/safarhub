<?php

declare(strict_types=1);

namespace App\Controller;

use Doctrine\DBAL\Connection;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;

/**
 * Business metrics for Prometheus (text exposition format). Not under /api:
 * the gateway never relays it, only the monitoring network scrapes it.
 */
final class MetricsController
{
    #[Route('/metrics', methods: ['GET'])]
    public function __invoke(Connection $db): Response
    {
        $lines = [
            '# HELP safarhub_bookings Bookings by status',
            '# TYPE safarhub_bookings gauge',
        ];
        foreach ($db->fetchAllKeyValue('SELECT status, COUNT(*) FROM booking GROUP BY status') as $status => $count) {
            $lines[] = sprintf('safarhub_bookings{status="%s"} %d', preg_replace('/[^a-z_]/', '', (string) $status), $count);
        }
        $outbox = $db->fetchAssociative(
            'SELECT COUNT(*) FILTER (WHERE published_at IS NULL) AS pending, COUNT(*) FILTER (WHERE published_at IS NULL AND attempts > 0) AS failing FROM outbox_message'
        ) ?: ['pending' => 0, 'failing' => 0];
        $oldest = $db->fetchOne('SELECT MIN(occurred_at) FROM outbox_message WHERE published_at IS NULL');
        $lag = false !== $oldest && null !== $oldest ? max(0, time() - (new \DateTimeImmutable((string) $oldest, new \DateTimeZone('UTC')))->getTimestamp()) : 0;

        array_push($lines,
            '# HELP safarhub_outbox_pending Domain events not yet published to RabbitMQ',
            '# TYPE safarhub_outbox_pending gauge',
            sprintf('safarhub_outbox_pending %d', $outbox['pending']),
            '# HELP safarhub_outbox_failing Pending events whose publication already failed at least once',
            '# TYPE safarhub_outbox_failing gauge',
            sprintf('safarhub_outbox_failing %d', $outbox['failing']),
            '# HELP safarhub_outbox_lag_seconds Age of the oldest unpublished event',
            '# TYPE safarhub_outbox_lag_seconds gauge',
            sprintf('safarhub_outbox_lag_seconds %d', $lag),
            '# HELP safarhub_holds_active Unpaid holds currently reserving inventory',
            '# TYPE safarhub_holds_active gauge',
            sprintf('safarhub_holds_active %d', $db->fetchOne("SELECT COUNT(*) FROM booking WHERE status = 'held'")),
            '# HELP safarhub_properties_published Properties visible on the site',
            '# TYPE safarhub_properties_published gauge',
            sprintf('safarhub_properties_published %d', $db->fetchOne("SELECT COUNT(*) FROM property WHERE status = 'published'")),
        );

        return new Response(implode("\n", $lines)."\n", 200, ['Content-Type' => 'text/plain; version=0.0.4']);
    }
}

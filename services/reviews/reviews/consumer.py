"""RabbitMQ consumer (same topology rules as the other SafarHub consumers)."""

from __future__ import annotations

import asyncio
import logging

import aio_pika

from .config import Settings
from .worker import Outcome, Worker

log = logging.getLogger("reviews.consumer")

EXCHANGE = "safarhub.events"
QUEUE = "reviews.events"
DLX = "safarhub.events.dlx.reviews"
DLQ = "reviews.events.dlq"
RETRY_HEADER = "x-safarhub-retries"


async def consume(settings: Settings, worker: Worker, stop: asyncio.Event) -> None:
    delay = 1
    while not stop.is_set():
        try:
            connection = await aio_pika.connect_robust(settings.amqp_url)
            async with connection:
                channel = await connection.channel()
                await channel.set_qos(prefetch_count=settings.prefetch)
                exchange = await channel.declare_exchange(EXCHANGE, aio_pika.ExchangeType.TOPIC, durable=True)
                dlx = await channel.declare_exchange(DLX, aio_pika.ExchangeType.FANOUT, durable=True)
                dlq = await channel.declare_queue(DLQ, durable=True)
                await dlq.bind(dlx)
                queue = await channel.declare_queue(QUEUE, durable=True, arguments={"x-dead-letter-exchange": DLX})
                await queue.bind(exchange, routing_key="review.submitted")
                log.info("Consuming %s", QUEUE)
                delay = 1
                async with queue.iterator() as messages:
                    async for message in messages:
                        await _on_message(message, worker, exchange, settings)
                        if stop.is_set():
                            break
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            log.warning("RabbitMQ unavailable (%s), retry in %ds", exc, delay)
            await asyncio.sleep(delay)
            delay = min(30, delay * 2)


async def _on_message(message: aio_pika.abc.AbstractIncomingMessage, worker: Worker, exchange, settings: Settings) -> None:
    retries = int((message.headers or {}).get(RETRY_HEADER, 0))
    outcome = await worker.handle(message.body, retries, settings.max_retries)
    if outcome is Outcome.ACK:
        await message.ack()
    elif outcome is Outcome.DEAD_LETTER:
        await message.reject(requeue=False)
    else:
        await asyncio.sleep(0.5 * 2**retries)
        await exchange.publish(
            aio_pika.Message(
                body=message.body,
                headers={**(message.headers or {}), RETRY_HEADER: retries + 1},
                content_type="application/json",
                delivery_mode=aio_pika.DeliveryMode.PERSISTENT,
            ),
            routing_key=message.routing_key or "review.submitted",
        )
        await message.ack()

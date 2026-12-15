<?php

declare(strict_types=1);

namespace App\Http;

use Symfony\Component\HttpKernel\Exception\HttpException;

/** An error meant for the client, rendered as RFC 9457 problem details. */
final class ApiException extends HttpException
{
    /**
     * @param array<string, list<string>> $errors  field => messages
     * @param array<string, string>       $headers
     */
    public function __construct(int $status, string $detail, public readonly array $errors = [], array $headers = [])
    {
        parent::__construct($status, $detail, null, $headers);
    }
}

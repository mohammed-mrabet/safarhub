<?php

declare(strict_types=1);

namespace App\EventListener;

use App\Http\ApiException;
use Doctrine\ORM\OptimisticLockException;
use Psr\Log\LoggerInterface;
use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Event\ExceptionEvent;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Symfony\Component\Validator\Exception\ValidationFailedException;

/**
 * Every error of the API is an RFC 9457 "problem+json" document. Unexpected
 * errors are logged with their request id and answered with a generic 500:
 * no stack trace, SQL or file path ever reaches the client.
 */
final class ProblemDetailsListener
{
    public function __construct(private readonly LoggerInterface $logger)
    {
    }

    #[AsEventListener(priority: -10)]
    public function __invoke(ExceptionEvent $event): void
    {
        $request = $event->getRequest();
        if (!str_starts_with($request->getPathInfo(), '/api/')) {
            return;
        }
        $e = $event->getThrowable();
        $errors = [];

        if ($e instanceof ApiException) {
            $status = $e->getStatusCode();
            $detail = $e->getMessage();
            $errors = $e->errors;
        } elseif (null !== $validation = self::validationFailure($e)) {
            $violations = $validation->getViolations();
            $status = 422;
            $detail = 'The request contains invalid data.';
            foreach ($violations as $v) {
                $errors[$v->getPropertyPath() ?: '_'][] = (string) $v->getMessage();
            }
        } elseif ($e instanceof OptimisticLockException) {
            $status = 409;
            $detail = 'This item was modified by someone else. Reload and try again.';
        } elseif ($e instanceof HttpExceptionInterface) {
            $status = $e->getStatusCode();
            $detail = $status >= 500 ? 'Internal error.' : ($e->getMessage() ?: Response::$statusTexts[$status] ?? 'Error');
        } else {
            $status = 500;
            $detail = 'Internal error.';
        }

        if ($status >= 500) {
            $this->logger->error('Unhandled API error', [
                'exception' => $e,
                'request_id' => $request->headers->get('X-Request-Id'),
            ]);
        }

        $body = [
            'type' => 'about:blank',
            'title' => Response::$statusTexts[$status] ?? 'Error',
            'status' => $status,
            'detail' => $detail,
        ];
        if ([] !== $errors) {
            $body['errors'] = $errors;
        }
        $headers = ['Content-Type' => 'application/problem+json'];
        if ($e instanceof HttpExceptionInterface) {
            $headers += array_intersect_key($e->getHeaders(), ['Retry-After' => 1, 'WWW-Authenticate' => 1]);
        }
        $event->setResponse(new JsonResponse($body, $status, $headers));
    }

    private static function validationFailure(\Throwable $e): ?ValidationFailedException
    {
        if ($e instanceof ValidationFailedException) {
            return $e;
        }
        $previous = $e->getPrevious();

        return $previous instanceof ValidationFailedException ? $previous : null;
    }
}

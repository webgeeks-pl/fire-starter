using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;

namespace <%= apiNamespace %>.Common;

public class GlobalExceptionHandler(ILogger<GlobalExceptionHandler> logger) : IExceptionHandler {
	public async ValueTask<bool> TryHandleAsync(HttpContext context, Exception exception,
		CancellationToken cancellationToken) {
		// Only our own exception types become 4xx. Built-in ones (KeyNotFoundException, ArgumentException, ...) are also
		// thrown by framework and library code, so they stay 500s: a bug must not look like a client error.
		var (statusCode, title) = exception switch {
			NotFoundException => (StatusCodes.Status404NotFound, "Resource not found"),
			_ => (StatusCodes.Status500InternalServerError, "An unexpected error occurred")
		};

		var isServerError = statusCode >= StatusCodes.Status500InternalServerError;
		if (isServerError) {
			logger.LogError(exception, "Unhandled exception for {Method} {Path}",
				context.Request.Method, context.Request.Path);
		}

		context.Response.StatusCode = statusCode;
		await context.Response.WriteAsJsonAsync(new ProblemDetails {
			Status = statusCode,
			Title = title,
			// Internal details (SQL errors, stack traces) must never reach clients.
			Detail = isServerError ? null : exception.Message,
			Instance = context.Request.Path
		}, cancellationToken);

		return true;
	}
}

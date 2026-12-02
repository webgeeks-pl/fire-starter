namespace <%= apiNamespace %>.Common;

/// <summary>
/// Becomes a 404 whose message is shown to clients, so the message must be safe to show.
/// </summary>
public class NotFoundException(string message) : Exception(message);

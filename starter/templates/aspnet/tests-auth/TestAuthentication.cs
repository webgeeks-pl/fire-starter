using System.Security.Claims;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace <%= testsNamespace %>;

/// <summary>
/// Stands in for the identity provider, so tests don't need one running. A request is signed in when it carries
/// "Authorization: Test"; anything else is anonymous and gets the same 401 a missing token would.
/// </summary>
public static class TestAuthentication {
	public const string Scheme = "Test";

	public static void Add(IServiceCollection services) {
		services.AddAuthentication(Scheme).AddScheme<AuthenticationSchemeOptions, Handler>(Scheme, _ => { });
	}

	public static HttpClient CreateSignedInClient(this ApiFactory factory) {
		var client = factory.CreateClient();
		client.DefaultRequestHeaders.Authorization = new(Scheme);
		return client;
	}

	private sealed class Handler(
		IOptionsMonitor<AuthenticationSchemeOptions> options,
		ILoggerFactory logger,
		UrlEncoder encoder) : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder) {
		protected override Task<AuthenticateResult> HandleAuthenticateAsync() {
			if (Request.Headers.Authorization != TestAuthentication.Scheme) {
				return Task.FromResult(AuthenticateResult.NoResult());
			}

			var identity = new ClaimsIdentity([new Claim("sub", "test-user"), new Claim("name", "Test User")], TestAuthentication.Scheme);
			return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), TestAuthentication.Scheme)));
		}
	}
}

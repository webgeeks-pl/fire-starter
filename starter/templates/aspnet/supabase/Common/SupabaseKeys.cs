using Microsoft.IdentityModel.Protocols;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;
using Microsoft.IdentityModel.Tokens;

namespace <%= apiNamespace %>.Common;

/// <summary>
/// Supabase publishes its token signing keys as a key set but no OpenID discovery document, so the API reads the key
/// set directly. Only projects on asymmetric signing keys (the default for new ones) publish keys there.
/// </summary>
public sealed class SupabaseKeys : IConfigurationRetriever<OpenIdConnectConfiguration> {
	public async Task<OpenIdConnectConfiguration> GetConfigurationAsync(string address, IDocumentRetriever retriever,
		CancellationToken cancel) {
		var keys = new JsonWebKeySet(await retriever.GetDocumentAsync(address, cancel));
		var configuration = new OpenIdConnectConfiguration();
		foreach (var key in keys.GetSigningKeys()) {
			configuration.SigningKeys.Add(key);
		}
		return configuration;
	}
}

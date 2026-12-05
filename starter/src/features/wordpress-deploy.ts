import type { Context } from '../context.ts';
import { deploys, type WordpressApp } from '../model.ts';
import { actions, setupSteps } from './ci.ts';
import { wordpressPaths } from './wordpress.ts';
import { secretName } from './deploy.ts';

/** The settings each environment needs, in team-secrets; geek makes the SSH key when an environment is created. */
export const deploySecretKeys = [
	'SSH_HOST',
	'SSH_PORT',
	'SSH_USER',
	'SITE_PATH',
	'SSH_KNOWN_HOSTS',
	'SSH_KEY',
	'SSH_PUBLIC_KEY',
	'WP_CLI',
] as const;

const required = ['SSH_HOST', 'SSH_USER', 'SITE_PATH', 'SSH_KNOWN_HOSTS', 'SSH_KEY'];

export function wordpressDeploy(ctx: Context): void {
	const app = ctx.wordpress;
	if (!app || !deploys(ctx.answers)) {
		return;
	}
	ctx.project.addFile('.github/workflows/deploy.yml', workflow(ctx, app));
}

function workflow(ctx: Context, app: WordpressApp): string {
	const paths = wordpressPaths(ctx, app);
	const branches = ctx.answers.branches.slice(1);
	const secret = secretName(app.name);
	const build = app.options.react
		? `${setupSteps(ctx, '      ', true)}
      - run: ${ctx.pm.run(paths.pkg, 'build')}`
		: `      - uses: ${actions.checkout}`;
	// Unpacked next to the live folder and swapped in with two renames, so visitors never see half a copy.
	const copy = (
		from: string,
		to: string,
		exclude: string,
	) => `          tar -czf - -C ${from} ${exclude}. | ssh -F ~/.ssh/config site "set -e; cd $dir; t=${to}
            rm -rf \\$t.new \\$t.old; mkdir -p \\$t.new; tar -xzf - -C \\$t.new
            if [ -e \\$t ]; then mv \\$t \\$t.old; fi; mv \\$t.new \\$t; rm -rf \\$t.old"`;
	const theme = app.options.parentTheme;
	// A bought theme can't be installed from wordpress.org: it's uploaded once, in that site's wp-admin.
	const parentTheme = app.options.parentThemeFrom
		? `$WP_CLI theme is-installed ${theme} || { echo '::error::The ${theme} theme is not installed there: upload its zip in wp-admin (Appearance, Themes, Add New, Upload).'; exit 1; }`
		: `$WP_CLI theme is-installed ${theme} || $WP_CLI theme install ${theme}`;
	const pluginExcludes = app.options.react
		? '--exclude=./node_modules --exclude=./src --exclude=./package.json '
		: '';
	return `name: Deploy

# Promotions into ${branches.join(' and ')} deploy them: our theme and plugin are copied to the hosting over SSH.
# WordPress itself, other plugins and the content are managed in wp-admin there. Setting up: docs/deploy.md.
on:
  push:
    branches: [${branches.join(', ')}]
  # Run it again from the Actions tab, e.g. after changing secrets. Re-running an older run deploys that version.
  workflow_dispatch:

# One deploy per environment at a time. A newer one waits rather than cancelling one halfway.
concurrency:
  group: deploy-\${{ github.ref_name }}
  cancel-in-progress: false

permissions:
  contents: read

jobs:
  ${app.name}:
    name: ${paths.dir}/ to the hosting
    runs-on: ubuntu-latest
    environment:
      name: \${{ github.ref_name }}
    timeout-minutes: 15
    env:
      ENVIRONMENT: \${{ github.ref_name }}
      ${secret}: \${{ secrets.${secret} }}
    steps:
      - name: Check the environment's settings
        run: |
          if [ -z "$${secret}" ]; then
            echo "::error::The $ENVIRONMENT environment has no ${secret}. Set it up (docs/deploy.md), then: just secrets-push $ENVIRONMENT"
            exit 1
          fi
          missing=""
          for key in ${required.join(' ')}; do
            [ -n "$(jq -r --arg key "$key" '.[$key] // empty' <<< "$${secret}")" ] || missing="$missing $key"
          done
          if [ -n "$missing" ]; then
            echo "::error::${secret} for $ENVIRONMENT is missing:$missing. Fill them in with: just secrets-edit ${app.name} $ENVIRONMENT"
            exit 1
          fi
${build}
      - name: Connect to the hosting
        run: |
          value() { jq -r --arg key "$1" '.[$key] // empty' <<< "$${secret}"; }
          for key in SSH_HOST SSH_USER SITE_PATH; do echo "::add-mask::$(value "$key")"; done
          install -d -m 700 ~/.ssh
          (umask 077; value SSH_KEY > ~/.ssh/deploy; value SSH_KNOWN_HOSTS > ~/.ssh/known_hosts)
          # The host must match the fingerprint in the secrets: a server pretending to be it gets nothing.
          # Full paths, and -F on every call: ssh finds "~" from the system's user, which needn't be $HOME.
          cat > ~/.ssh/config <<EOF
          Host site
            HostName $(value SSH_HOST)
            Port $(value SSH_PORT | grep . || echo 22)
            User $(value SSH_USER)
            IdentityFile $HOME/.ssh/deploy
            UserKnownHostsFile $HOME/.ssh/known_hosts
            IdentitiesOnly yes
            StrictHostKeyChecking yes
            BatchMode yes
          EOF
          {
            echo "SITE_PATH=$(value SITE_PATH)"
            echo "WP_CLI=$(value WP_CLI | grep . || echo wp)"
          } >> "$GITHUB_ENV"
          ssh -F ~/.ssh/config site true || {
            echo "::error::Couldn't log in over SSH. Check SSH_HOST, SSH_PORT and SSH_USER, that the hosting has SSH_PUBLIC_KEY among its keys, and that SSH_KNOWN_HOSTS is what ssh-keyscan prints for it (docs/deploy.md)."
            exit 1
          }
          ssh -F ~/.ssh/config site "test -f $(printf %q "$(value SITE_PATH)")/wp-config.php" || {
            echo "::error::No WordPress in SITE_PATH on the hosting. Install WordPress there first (docs/deploy.md)."
            exit 1
          }
      - name: Copy the theme and plugin
        run: |
          dir=$(printf %q "$SITE_PATH")
${copy(paths.theme, `wp-content/themes/${paths.slug}`, '')}
${copy(paths.plugin, `wp-content/plugins/${paths.slug}`, pluginExcludes)}
      - name: Switch them on
        run: |
          ssh -F ~/.ssh/config site "set -e; cd $(printf %q "$SITE_PATH")
            ${parentTheme}
            $WP_CLI plugin activate ${paths.slug}; $WP_CLI theme activate ${paths.slug}; $WP_CLI cache flush"
          # A template edited on the site is stored there and shown instead of ours, so our change to it won't appear.
          edited=$(ssh -F ~/.ssh/config site "cd $(printf %q "$SITE_PATH") && $WP_CLI post list --post_type=wp_template,wp_template_part --field=post_name" | xargs)
          if [ -n "$edited" ]; then
            echo "::warning::Edited in this site's Site Editor, so it shows those instead of the theme's: $edited. Reset them there (Templates → … → Reset), after moving the edits into the theme if they should stay (docs/wordpress.md)."
          fi
      - name: Forget the key
        if: always()
        run: rm -rf ~/.ssh
`;
}

export function wordpressDeployDoc(
	ctx: Context,
	app: WordpressApp,
): { file: string; title: string; summary: string; body: string } {
	const paths = wordpressPaths(ctx, app);
	const [, staging = 'staging', production = 'production'] = ctx.answers.branches;
	return {
		file: 'deploy.md',
		title: 'Deploying',
		summary: `how ${staging} and ${production} get deployed, and setting up the hosting`,
		body: `
Merging into \`${staging}\` or \`${production}\` deploys it, usually with \`just promote ${staging}\`, through the
[Deploy workflow](../.github/workflows/deploy.yml). It copies **our theme and plugin** to the hosting over SSH and
switches them on. Nothing else:

- WordPress, the other plugins and their updates are managed in that site's wp-admin, by us or the client.
- Content (pages, products, orders, uploads) lives in that site's database and folders, and never comes from git.

Each environment is its own WordPress install, for example \`${staging}.example.pl\` and \`example.pl\`.

## Setting up an environment

Once per environment, here for ${staging}:

1. **On the hosting**: install WordPress for that address (most hosting panels have a one-click installer), and turn
   on SSH access. Note the SSH host, port and user, and the folder WordPress is in.
2. **The plugins**: in that wp-admin, install the ones in [\`${paths.dir}/site.json\`](../${paths.dir}/site.json)
   under \`plugins\` and \`manual\`, and the theme it names. Those under \`manual\` are uploaded as zips (Plugins →
   Add New → Upload), and so is a bought theme, the one with \`themeFrom\` (Appearance → Themes → Add New → Upload). Those under \`local\` are only for our machines. Give the client a Shop manager account, not an
   administrator one (see [WordPress](wordpress.md#on-staging-and-production)).
3. **The secrets**:
   \`\`\`sh
   just secrets-edit ${app.name} ${staging}
   \`\`\`
   Fill in \`SSH_HOST\`, \`SSH_PORT\`, \`SSH_USER\` and \`SITE_PATH\` (the WordPress folder, like
   \`/home/user/domains/${staging}.example.pl/public_html\`). \`SSH_KEY\` is a new key made for this environment;
   when you save, geek prints its public half: add that in the hosting panel's SSH keys. For \`SSH_KNOWN_HOSTS\`,
   paste what this prints:
   \`\`\`sh
   ssh-keyscan -p <port> <host>
   \`\`\`
   \`WP_CLI\` can stay empty, unless WP-CLI isn't called \`wp\` there.
4. \`just secrets-push ${staging}\`, then \`just promote ${staging}\` and watch it in the Actions tab.

If something's missing, the deploy's first step says what.

## Keeping the key safe

The SSH key opens the whole hosting account, so:

- It's only in team-secrets (encrypted) and the GitHub environment. Never copy it to a laptop.
- Anyone who can push to this repository could change the workflow to use it: give write access only to the team.
- If it might have leaked: delete it in the hosting panel, empty \`SSH_KEY\` in \`just secrets-edit ${app.name} ${staging}\`
  and save. geek puts a new key there and prints its public half for the panel. Then \`just secrets-push ${staging}\`.

## Day to day

| You want to | Do |
|---|---|
| Deploy | \`just promote ${staging}\`, later \`just promote ${production}\` |
| Roll back | re-run an earlier successful Deploy run: it copies the code of that run |
| Use changed secrets | \`just secrets-push ${staging}\`, then in the Actions tab: Deploy → **Run workflow** on \`${staging}\` |

A deploy swaps the theme and plugin folders in one step, so the site never runs half of a new version.
`,
	};
}

/**
 * Host lists for `domain_allow_list` that let package managers work in a restricted sandbox.
 *
 * Allow-listed traffic passes through the console, so large installs are slow. Prefer installing packages in
 * an image and allow-listing only what the agent still needs at run time. A tool that needs a host missing
 * from a list gets 403 from the egress proxy; add that host.
 *
 * @example
 * import { network } from "@convox-dev/sandbox";
 * await cx.create({ snapshot: "convox-python", domainAllowList: network.combine(network.PYPI, ["api.openai.com"]) });
 */

/** The most hosts one sandbox's `domain_allow_list` may hold. */
export const MAX_DOMAINS = 50;

/** pip, uv and poetry against PyPI. */
export const PYPI = ["pypi.org", "files.pythonhosted.org"] as const;
/** npm and pnpm against the npm registry. */
export const NPM = ["registry.npmjs.org"] as const;
/** Yarn's registry mirror and Yarn releases. */
export const YARN = ["registry.yarnpkg.com", "repo.yarnpkg.com"] as const;
/** Go modules through the default module proxy and checksum database. */
export const GO = ["proxy.golang.org", "sum.golang.org"] as const;
/** Maven Central, for Maven and Gradle. */
export const MAVEN = ["repo.maven.apache.org", "repo1.maven.org"] as const;
/** Gradle distributions and the plugin portal. Combine with MAVEN for dependencies. */
export const GRADLE = ["services.gradle.org", "downloads.gradle.org", "plugins.gradle.org", "plugins-artifacts.gradle.org"] as const;
/** dotnet restore against nuget.org. */
export const NUGET = ["api.nuget.org", "globalcdn.nuget.org"] as const;
/** cargo against crates.io. */
export const CRATES = ["crates.io", "index.crates.io", "static.crates.io"] as const;
/** gem and bundler against rubygems.org. */
export const RUBYGEMS = ["rubygems.org", "index.rubygems.org"] as const;
/** composer against Packagist; most packages download from GitHub. */
export const PACKAGIST = ["repo.packagist.org", "packagist.org", "codeload.github.com"] as const;
/** mix against Hex. */
export const HEX = ["hex.pm", "repo.hex.pm", "builds.hex.pm"] as const;
/** dart pub against pub.dev. */
export const PUB = ["pub.dev", "pub.dartlang.org"] as const;
/** install.packages() against CRAN. */
export const CRAN = ["cloud.r-project.org"] as const;
/** apt-get in the built-in images (Debian bookworm). */
export const DEBIAN = ["deb.debian.org", "security.debian.org"] as const;
/** git clone over HTTPS, release downloads and raw files from GitHub. */
export const GITHUB = ["github.com", "api.github.com", "codeload.github.com", "raw.githubusercontent.com", "objects.githubusercontent.com"] as const;

/** Merges host lists in order, without duplicates. Throws when the result holds more than MAX_DOMAINS hosts. */
export function combine(...lists: ReadonlyArray<readonly string[]>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const hosts of lists) {
    for (const host of hosts) {
      const h = host.trim().toLowerCase();
      if (h && !seen.has(h)) {
        seen.add(h);
        out.push(h);
      }
    }
  }
  if (out.length > MAX_DOMAINS) {
    throw new RangeError(`${out.length} hosts; a domain_allow_list holds at most ${MAX_DOMAINS}`);
  }
  return out;
}

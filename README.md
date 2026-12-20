# @keetanetwork/pulumi-components

[![npm version](https://img.shields.io/npm/v/@keetanetwork/pulumi-components.svg)](https://www.npmjs.com/package/@keetanetwork/pulumi-components)

Pulumi components for deploying Keeta Network services on Google Cloud.
One `CloudRunService` gives you a Cloud Run service with its image build,
Cloud SQL (PostgreSQL) database, Redis, VPC, background worker and
migration job; `StaticWebApp` and `FullStackApp` add static sites and HTTPS
load balancers. Keeta Network uses these components to run its own Anchors,
explorer and wallet.

## Features

- **`CloudRunService`**: Cloud Run with a local Docker or Cloud Build image
  build, Cloud SQL PostgreSQL, Memorystore Redis, a VPC connector, a worker
  (managed instance group or Cloud Run worker pool) and a migration job.
- **Profiles**: environment (`development`, `test`, `production`) and size
  (`small`, `medium`, `large`) presets for tiers, backups, deletion
  protection and connection pools, with a connection budget check.
- **`StaticWebApp`**: upload a directory to Cloud Storage and serve it
  through Cloud CDN and an HTTPS load balancer with a managed certificate.
- **`FullStackApp`**: a static frontend and a Cloud Run backend behind one
  load balancer.
- **`EnvManager`**: environment variables and Secret Manager secrets for
  Cloud Run, jobs and workers.
- **`DockerImage`**: content-versioned image builds pushed to Artifact Registry.

## Installation

```bash
npm install @keetanetwork/pulumi-components
npm install @pulumi/pulumi @pulumi/gcp @pulumi/command @pulumi/random @pulumi/tls
```

The Pulumi packages are peer dependencies, so your program and this library
share one copy of each. Install them in these ranges, or newer within the
same major version:

- `@pulumi/pulumi` `^3.272.0`
- `@pulumi/gcp` `^9.30.0`
- `@pulumi/command` `^1.1.3`
- `@pulumi/random` `^4.18.4`
- `@pulumi/tls` `^5.2.3`

Requires Node.js 24.

Upgrading from 1.x? Read [UPGRADING.md](https://github.com/KeetaNetwork/pulumi-components/blob/main/UPGRADING.md).

## Quick start

```ts
import * as path from 'node:path';
import * as keetapulumi from '@keetanetwork/pulumi-components';

// A Cloud Run service with a PostgreSQL database, built remotely with Cloud Build
export const backend = new keetapulumi.gcp.apps.CloudRunService('my-backend', {
	gcp: { project: 'my-project' },
	region: 'us-central1',
	image: {
		build: {
			directory: path.join(__dirname, 'app'),
			imageName: 'my-app',
			registryUrl: 'us-central1-docker.pkg.dev/my-project/my-repo',
			remote: {}
		}
	},
	database: {},
	profile: { environment: 'production', size: 'small' }
});
```

Complete Pulumi programs are in [`examples/`](https://github.com/KeetaNetwork/pulumi-components/tree/main/examples):
[Cloud Run with a database](https://github.com/KeetaNetwork/pulumi-components/tree/main/examples/cloudrun-with-db),
[container MIG](https://github.com/KeetaNetwork/pulumi-components/tree/main/examples/container-mig),
[full-stack app](https://github.com/KeetaNetwork/pulumi-components/tree/main/examples/fullstack-app) and
[static web app](https://github.com/KeetaNetwork/pulumi-components/tree/main/examples/static-webapp).

## Components

### GCP

#### StaticWebApp
Uploads a directory of static files to a bucket and serves it from a backend bucket. With `loadBalancer` it also creates the HTTPS load balancer, certificate and DNS records.
```js
const site = new keetapulumi.gcp.apps.StaticWebApp('my-site', {
	// Directory with the files to upload
	staticFilesPath: path.join(__dirname, 'static'),
	bucketConfig: { location: 'US' },

	// Optional: cache lifetimes in seconds and Cloud CDN
	cacheControl: { indexTTL: 10, assetsTTL: 86400, defaultTTL: 300 },
	cdn: { enabled: true },

	// Optional: without it only the backend bucket is created, for use in a bigger load balancer
	loadBalancer: { domain: 'www.example.com', dnsZoneId: 'my-zone', ssl: { domains: [ 'www.example.com' ] }}
});
```

##### Uploading with one resource (`upload: 'sync'`)
By default a `StaticWebApp` uploads one `BucketObject` per file (`upload: 'objects-retain'`, every object with `retainOnDelete`; `'objects'` retains only `retainPrefixes`, as 2.0.0 did), so a site with a thousand files is a thousand resources and a thousand state writes on every `pulumi up` that touches them. With `upload: 'sync'` it uses one `BucketSync` instead (also available on its own, in `gcp.bucket`). The program writes a manifest of the files (SHA-256, content type, cache header) to a temporary file, and one `command.local.Command` runs a script of this package that uploads only the files that differ. It uploads `assets/` (the `cacheControl.assetsPrefix`) first, then the other files, then `index.html`, and only then deletes stale files. Files under `assets/` are never deleted, so a page of an older version keeps loading.

- Only the manifest hash, the bucket and the caller go into the state. The script calls Cloud Storage with Application Default Credentials, as the account in `impersonateServiceAccount` (`sync.impersonateServiceAccount` on a `StaticWebApp`), or the stack's `gcp:impersonateServiceAccount`. It does not read the account from a `gcp.Provider` you pass, so a component with its own provider that impersonates must also pass the account here. That account needs `storage.objects.list`, `create` and `delete` on the bucket.
- `pulumi preview` shows one `~ update` of the command when any file changes; the uploaded and deleted names are in its output. `pulumi refresh` does not see objects changed by hand.
- Removing a `BucketSync` from the program leaves its objects in the bucket.
- `BucketSync` on its own takes `prefix` to sync into one folder of a shared bucket; objects outside it are never touched. For example, docs shipped as a ZIP: extract it to a temporary directory in the program and pass `{ bucketName, path: '<tmp>/client', prefix: 'docs/', uploadLast: [], deleteAfterUpload: true }`. The manifest hashes the file contents, not the directory, so a new temporary directory does not cause a sync.
- Content types come from the file extension (`gcp.bucket.contentTypeOf`, which now also knows `.wasm`, `.mjs`, `.webmanifest`, `.ico`, `.avif`, `.ttf`/`.otf`, `.map`, `.csv`, `.pdf` and common audio and video types), or from your `computeContentType`. In the objects modes a file with one of the newly known extensions gets its new content type in place on the next `pulumi up`.
- The sync reads the files when the bucket name is known. If the program writes into `staticFilesPath` inside an `apply` (configuration filled into the built assets, for example), pass that write's output as `staticFilesReady`, so the sync hashes and uploads the written files. The objects modes ignore it; there, make the bucket depend on the write (for example through a bucket label that resolves after it).
- `retainPrefixes` (default `[cacheControl.assetsPrefix]`, pass `[]` to retain nothing) chooses what is never deleted, in every mode. `sync: { uploadLast, prune, concurrency }` tunes the sync (defaults `['index.html']`, `true`, `16`).

A package that wraps a `StaticWebApp` should take `upload` as an argument and pass it through, so each deployment chooses its own mode.

Before 2.1, objects that were not under the assets prefix had no `retainOnDelete`. Removing them from the program makes Pulumi delete them at the end of the `pulumi up`, after the sync has uploaded the same names, so a stack must hold `retainOnDelete` on every object before it switches:
1. Run one `pulumi up` on 2.1 with the default (`'objects-retain'`). Every object gets `retainOnDelete` in the state; nothing is uploaded. A stack that sets `upload: 'objects'` must change it to `'objects-retain'` for this step.
2. Set `upload` to `'sync'` and `pulumi up`. The objects leave the state but stay in the bucket. The sync uploads every file once more, unchanged, because it keeps the SHA-256 of each object in its metadata (`keeta-sha256`) and the old objects have none; it keeps the usual order, so the site serves throughout.

If a stack went straight to `'sync'` without step 1, the end of that `pulumi up` deleted the files that the sync had just uploaded, except the retained ones (`index.html` is gone), and the next `pulumi up` does not run the sync again because no file changed. To restore the site, run the sync again: `pulumi up --replace '<URN of the <name>-sync-sync command>'` (find it with `pulumi stack --show-urns`).

#### CloudRunService
A Cloud Run service with an image that is either given (`image.uri`) or built from a directory (`image.build`, locally with Docker or remotely with Cloud Build when `remote` is set). `database`, `kv`, `vpc`, `worker` and `migration` add Cloud SQL, Redis, a VPC with connector, a worker and a migration job. `migration.enabled` requires `database`.
```js
const backend = new keetapulumi.gcp.apps.CloudRunService('my-backend', {
	gcp: { project: 'my-project' },
	region: 'us-central1',

	image: {
		build: {
			directory: path.join(__dirname, 'app'),
			imageName: 'my-app',
			registryUrl: 'us-central1-docker.pkg.dev/my-project/my-repo',
			remote: {}
		}
	},

	database: { tier: 'db-f1-micro' },
	migration: { enabled: true, container: { entrypoint: [ 'node', 'dist/migrate.js' ] }},
	service: { cpuLimit: 1, memoryLimit: 512 }
});
```

#### Profiles
A profile fills in the settings of a deployment that depend on its environment and its size. The two choices are independent (a test deployment can be large; a small production app still has deletion protection and backups). An explicit argument always beats the profile, and the profile beats the default of the library.
```js
const backend = new keetapulumi.gcp.apps.CloudRunService('my-backend', {
	gcp: { project: 'my-project' },
	region: 'us-central1',
	image: { uri: 'us-central1-docker.pkg.dev/my-project/my-repo/app:1' },
	database: {},
	worker: { kind: 'crwp' },
	profile: { environment: 'production', size: 'small' },

	// Beats the profile: db-custom-1-3840 instead of db-g1-small
	// database: { tier: 'db-custom-1-3840' }
});
```
- `environment` sets `database.deletionProtection` (true for `production`), `database.backups` (none for `development`; daily with 3 kept for `test`; point-in-time recovery with 14 kept and 7 days of logs for `production`) and `database.queryInsights` (on in every environment, as it is without a profile; set it to `false` to turn it off).
- `size` sets the database `tier` and `flags.max_connections`, `service.maxInstances`, `database.poolSize`, `worker.poolSize`, the VPC connector range and `kv.memorySizeGb` (a profile makes `kv.memorySizeGb` optional; without a profile it is still required, and leaving it out throws a `CloudRunServiceArgsError`). Each part applies only where the app has it: a profile adds no database, worker, key-value store or network. It does not touch an `AppNetwork` that you pass as `network`.

| size | tier | `max_connections` | web instances x pool | worker pool |
|---|---|---|---|---|
| small | `db-g1-small` | 75 | 12 x 5 | 7 |
| medium | `db-custom-1-3840` | 155 | 12 x 10 | 16 |
| large | `db-custom-4-15360` | 850 | 70 x 10 | 64 |

Each size fits its own connection budget (the pools of the service and the worker within `max_connections` less 10%). An explicit `database.tier` brings the default `max_connections` of that tier (not the one of the profile) unless you give `database.flags.max_connections`; for a tier the library does not know, give the flag (without it the constructor throws a `CloudRunServiceArgsError`). A plain whole-number `autoscaling.knative.dev/maxScale` annotation in `service.annotations` counts as `service.maxInstances` for the connection budget. A profile with a database runs the connection budget check, so changing one number without the others (for example a larger `database.poolSize`) can throw a `ConnectionBudgetExceededError`. Adding a profile to an existing app changes its tier and `max_connections` (a restart of Cloud SQL), its deletion protection and backups: read `pulumi preview` first.

`keetapulumi.gcp.profiles.profiles[environment][size]` (and `keetapulumi.gcp.profiles.resolveProfile(profile)`) holds the same values as arguments, to spread yourself: `{ ...keetapulumi.gcp.profiles.profiles.production.small }`. They are `database`, `service`, `worker`, `vpc` (the connector; leave it out when you pass a `network`) and `kv` (`memorySizeGb` only; leave it out unless the app has a key-value store, because `kv` adds one).

#### FullStackApp
A `StaticWebApp` frontend and a `CloudRunService` backend behind one HTTPS load balancer. Requests under `routing.apiPrefix` (default `/api`) go to the backend, the static paths go to the bucket. Pass `frontend: null` for a backend only.
```js
const app = new keetapulumi.gcp.apps.FullStackApp('my-app', {
	loadBalancer: { domain: 'app.example.com', dnsZoneId: 'my-zone', ssl: { domains: [ 'app.example.com' ] }},
	frontend: { staticFilesPath: path.join(__dirname, 'static') },
	backend: { /* the arguments of CloudRunService */ },
	routing: { apiPrefix: '/api' }
});
```

#### Cloud Run Env Manager
```js
new keetapulumi.gcp.cloudrun.EnvManager('mycloudrun-env', {
	variables: {
		PLAINTEXT_VARIABLE: 'Hello',
		PLAINTEXT_VARIABLE_TWO: { value: 'Hello', secret: false },
		SECRET_VARIABLE: { value: pulumi.random(), secret: true }
	},

	// serviceAccount/secretRegionName are optional
	// These both must be defined when you have one or more secrets
	// The service account is used to grant read access to the secrets that are being created
	serviceAccount: pulumi.interpolate`serviceAccount:${new gcp.serviceaccount.Account().email}`,
	secretRegionName: 'us-east1'
}, { provider });
```

### Docker
`DockerImage` builds with local Docker, or with Cloud Build when `serviceAccount`, `bucket` and `provider` are all given.
```js
const image = new keetapulumi.docker.DockerImage('mydockerimage', {
	// Docker image name
	imageName: 'my-app',

	// Registry to push image to
	registryUrl: 'gcr.io/xyz',

	versioning: {
		type: 'FILE', // 'FILE' | 'PLAIN' | 'GIT'

		// If type is FILE, specify a path to generate a hash from
		fromFile: './path/to/file'

		// If type is PLAIN, use `value: '0.0.0'` instead.
		// If type is GIT, use `directory: './path/to/repo'` and an optional `commitID`.
	},

	// Docker --build-arg's
	buildArgs: {
		ARG_TO_PASS: 'node16'
	},

	// Directory to build, or `{ type: 'DIRECTORY', directory, dockerfilePath?, excludePatterns? }`
	buildDirectory: './path/to/app',

	// Optional `--platform` value to pass to docker
	platform: 'linux/amd64',

	// Optional `--target` value to pass to docker
	buildTarget: 'production'
});

// The image with its digest, usable as a Cloud Run image
image.uri;

// Generate an identifier from a specific path
keetapulumi.docker.getFileResourceIdentifier('/path/to/file') // -> string
```

### Sleeper
```js
const vpc = new gcp.vpc();

const sleeper = keetapulumi.sleeper.makeSleeper('vpc-sleeper', vpc, 30);

// Will wait 30 seconds after VPC deletion to delete
const vpcconnector = new gcp.vpcaccess.connector('needs-sleeper', { ... }, { parent: sleeper })
```

#### Utils

```js
// Normalize a name to be used within a deployment
keetapulumi.utils.normalizeName('incorrect.NAME_valUE') // incorrect-name-value

const resp = await keetapulumi.utils.promisifyExec('tar', ['-xgf']);
/**
 * resp = {
 *  exitCode: 0,
 *  stdout: string[],
 *  stderr: string[]
 * }
 */
```

## Development

```bash
make            # build into dist/
make test-unit  # unit tests (no network or GCP)
make do-lint    # lint
```

## Releasing

Bump `version` in `package.json` on `main`, or on a `releases/v<major>` branch (as node does with `releases/v0.18`) for a patch to an older major. When the "Integration Tests" run for that push passes, the "Publish and Release" workflow builds and publishes the package, then creates the `releases/v<version>` tag and GitHub release with the tarball attached. Only the highest version gets the `latest` dist-tag and is marked as the latest release; an older major is published under `latest-<major>`. A version is published once, from the first commit whose integration tests pass while it has no `releases/v<version>` tag. When several merges land together, only the running integration test and the newest push run; a version bump on a skipped commit is published from the newest one. If the tests fail, re-run them or merge a fix: either publishes.

## License

ISC

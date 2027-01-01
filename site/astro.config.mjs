// SPDX-License-Identifier: Apache-2.0
import { readdirSync } from 'node:fs';
import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';
import starlightLinksValidator from 'starlight-links-validator';

// The Pages project site is https://mhidalgo-lab.github.io/agility-bridge/. The deploy workflow passes the values from
// actions/configure-pages; unset or empty means these defaults (a fork or a custom domain sets them).
const site = process.env.DOCS_SITE || 'https://mhidalgo-lab.github.io';
const base = process.env.DOCS_BASE || '/agility-bridge';

// P9-30: the guide is grouped by what the reader is doing, as on the relic-bridge site. A page of docs/guide/ that no
// group names is still listed, under "More guides", so a new page never disappears from the sidebar.
const guideGroups = [
  [
    'Get started',
    [
      'quickstart-local',
      'quickstart-remote',
      'clients',
      'claude-code-plugin',
      'configuration',
      'cli',
      'troubleshooting',
    ],
  ],
  [
    'Run a server',
    [
      'self-hosting',
      'cloudflare-deploy',
      'cloudflare-limits',
      'admin-guide',
      'multi-device',
      'migrating-config',
      'upgrading',
      'versioning',
    ],
  ],
  [
    'Access and security',
    [
      'security-basics',
      'access-model',
      'secrets',
      'identity-providers',
      'admin-access',
      'admin-panel',
      'audit-log',
      'verify-release',
    ],
  ],
  [
    'OAuth and phones',
    ['oauth-ides', 'oauth-phone', 'oauth-operator', 'oauth-how-it-works', 'oauth-troubleshooting'],
  ],
  [
    'Features',
    [
      'write-tools',
      'query-limits',
      'query-cache',
      'output-formats',
      'charts',
      'tasks',
      'observability',
      'registry-listing',
    ],
  ],
];

const known = new Set(guideGroups.flatMap(([, slugs]) => slugs));
const other = readdirSync(new URL('../docs/guide', import.meta.url))
  .filter((f) => f.endsWith('.md'))
  .map((f) => f.replace(/\.md$/, '').toLowerCase())
  .filter((s) => !known.has(s))
  .sort();
if (other.length > 0) guideGroups.push(['More guides', other]);

export default defineConfig({
  site,
  base,
  trailingSlash: 'always',
  telemetry: false,
  integrations: [
    starlight({
      title: 'agility-bridge',
      description:
        'Unofficial MCP server for Digital.ai Agility: guides, reference, security and design records.',
      social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/mhidalgo-lab/agility-bridge' }],
      // Pagefind search is built in; no setup needed.
      // Banner: "built from main" on every page. Footer: the project disclaimer on every page.
      components: {
        Banner: './src/components/Banner.astro',
        Footer: './src/components/Footer.astro',
      },
      lastUpdated: false,
      // Internal links and anchors are checked on every build (the sync step writes links with the base path).
      plugins: [starlightLinksValidator()],
      // tasks/ and pending-decisions/ stay out of the site (D-361); the rest of docs/ is grouped as on relic-bridge,
      // with the security evidence and the project records folded at the bottom.
      sidebar: [
        ...guideGroups.map(([label, slugs]) => ({
          label,
          items: slugs.map((s) => ({ slug: `guide/${s}` })),
        })),
        { label: 'Reference', items: [{ autogenerate: { directory: 'reference' } }] },
        {
          label: 'Design',
          items: [
            { slug: 'design/architecture' },
            { slug: 'design/threat-model' },
            { slug: 'design/research' },
          ],
        },
        { label: 'Decisions (ADRs)', collapsed: true, items: [{ autogenerate: { directory: 'adr' } }] },
        {
          label: 'Contributing and internals',
          collapsed: true,
          items: [{ autogenerate: { directory: 'dev' } }],
        },
        { label: 'Security evidence', collapsed: true, items: [{ autogenerate: { directory: 'security' } }] },
        {
          label: 'Project',
          collapsed: true,
          items: [
            { slug: 'roadmap' },
            { slug: 'future' },
            { slug: 'lessons-learned' },
            {
              label: 'Research notes',
              collapsed: true,
              items: [{ autogenerate: { directory: 'research' } }],
            },
            { label: 'Phase reviews', collapsed: true, items: [{ autogenerate: { directory: 'reviews' } }] },
          ],
        },
      ],
    }),
  ],
});

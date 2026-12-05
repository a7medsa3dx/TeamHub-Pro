import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const start = html.indexOf('async function stTenantControls()');
const end = html.indexOf("Owner.sTab = '';", start);
assert.ok(start >= 0 && end > start, 'central controls renderer must be defined before settings renderer');
const renderer = html.slice(start, end);
assert.match(renderer, /get_my_company_controls_context', \{ p_company_id: companyId \}/);
assert.match(renderer, /context\.ready !== true/);
assert.match(renderer, /context\.companyId !== companyId/);
assert.match(renderer, /await import\('\.\/src\/manager-controls\.mjs'\)/);
assert.match(renderer, /mountManagerControls\(/);
assert.match(renderer, /registerTeamHubComponents\(document\)/);
assert.match(renderer, /components: allowedComponents/);
assert.match(renderer, /appRoot: document/);
assert.match(renderer, /permissions: context\.permissions/);
assert.match(renderer, /companyId: context\.companyId/);
assert.match(renderer, /auth\.uid\(\)/);
assert.doesNotMatch(renderer, /window\.TEAMHUB_TENANT_CONTEXT/);
assert.match(renderer, /Existing C GROUP data and settings remain untouched|بيانات وإعدادات C GROUP الحالية لم يتم المساس بها/);
assert.match(html, /\['tenant-controls', 'التحكم المركزي'\]/);
assert.match(html, /Owner\.sTab === 'tenant-controls'\) await stTenantControls\(\)/);
assert.match(html, /async function applyTenantUIForSignedInAccount\(\)/);
assert.match(html, /get_my_company_controls_context/);
assert.match(html, /teamhub\.activeWorkspaceId/);
assert.match(html, /applyCompanyComponentSettings\(/);
assert.match(html, /applyTenantUIForSignedInAccount\(\)/);

assert.match(html, /get_my_company_workspaces/);
assert.match(html, /tenantWorkspaceChoice/);
assert.match(html, /get_my_company_controls_context', \{ p_company_id: companyId \}/);
assert.match(html, /workspaces\.some\(item => item\.company_id === companyId\)/);

console.log('Central manager-controls settings integration is present and uses server-derived tenant context.');

/**
 * TARS rebase seam guard for Tool Memory integration hooks across upstream files.
 * Fails immediately if a future upstream rebase silently drops a wiring call in
 * `initialize.ts`, `prepare.ts`, `classification.ts`, `chat.ts`, `ToolService.js`,
 * or `routes/tars/index.js`.
 */
import fs from 'fs';
import path from 'path';

const REPO_ROOT = path.resolve(__dirname, '../../../..');

function readNormalized(relativePath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relativePath), 'utf8').replace(/\s+/g, '');
}

describe('TARS Tool Memory rebase seam guards', () => {
  it('keeps prime, deferral, context, policy, and MCP sign-in deferral hooks wired in initialize.ts', () => {
    const src = readNormalized('packages/api/src/agents/initialize.ts');

    const primeAt = src.indexOf('primeTarsToolRecommendation(');
    const resolveAt = src.indexOf('resolveTarsToolMemoryDeferral(');
    const applyAt = src.indexOf(
      'if(effectiveDeferralEnabled){constdeferral=applyDeferredToolLoading(',
    );
    const signInAt = src.indexOf('registerMCPSignInTools(');
    const addCtxAt = src.indexOf('addTarsToolMemoryContext(');
    const policyAt = src.indexOf('enforceTarsToolMemoryPolicy(');

    expect(primeAt).toBeGreaterThan(-1);
    expect(src.indexOf('isPrimary:isInitialAgent', primeAt)).toBeGreaterThan(primeAt);
    expect(resolveAt).toBeGreaterThan(primeAt);
    expect(applyAt).toBeGreaterThan(resolveAt);
    expect(signInAt).toBeGreaterThan(applyAt);
    expect(src.indexOf('if(!effectiveDeferralEnabled){returnadded;}', signInAt)).toBeGreaterThan(
      signInAt,
    );
    expect(src.indexOf('toolOptions:effectiveToolOptions', signInAt)).toBeGreaterThan(signInAt);
    expect(addCtxAt).toBeGreaterThan(signInAt);
    expect(policyAt).toBeGreaterThan(addCtxAt);
  });

  it('keeps createLocalToolSearch delegating to wrapTarsLocalToolSearch in turnContext/prepare.ts', () => {
    const src = readNormalized('packages/api/src/agents/turnContext/prepare.ts');
    const fnAt = src.indexOf('exportfunctioncreateLocalToolSearch');
    const wrapAt = src.indexOf('returnwrapTarsLocalToolSearch(toolInstance,', fnAt);
    expect(fnAt).toBeGreaterThan(-1);
    expect(wrapAt).toBeGreaterThan(fnAt);
  });

  it('keeps createToolSearchDefinition delegating to extendTarsToolSearchSchema and extendTarsToolSearchDescription in classification.ts', () => {
    const src = readNormalized('packages/api/src/tools/classification.ts');
    const fnAt = src.indexOf('exportfunctioncreateToolSearchDefinition');
    const extAt = src.indexOf('extendTarsToolSearchSchema(', fnAt);
    const descAt = src.indexOf('extendTarsToolSearchDescription(', fnAt);
    expect(fnAt).toBeGreaterThan(-1);
    expect(extAt).toBeGreaterThan(fnAt);
    expect(descAt).toBeGreaterThan(fnAt);
  });

  it('keeps ToolService.js forwarding req, agentId, and conversationId into createLocalToolSearch', () => {
    const src = readNormalized('api/server/services/ToolService.js');
    const callAt = src.indexOf('createLocalToolSearch(createToolSearch,{');
    expect(callAt).toBeGreaterThan(-1);
    const slice = src.slice(callAt, callAt + 220);
    expect(slice).toContain('req,');
    expect(slice).toContain('agentId:agent?.id,');
    expect(slice).toContain('conversationId:req?.body?.conversationId,');
  });

  it('keeps tars/chat.ts passing toolMemory audit to buildTarsMirrorTrace and scheduling learn', () => {
    const src = readNormalized('packages/api/src/tars/chat.ts');
    expect(src).toContain('toolMemory:getTarsToolMemoryAudit(req,agentId)');
    expect(src).toContain('scheduleTarsToolMemoryLearn(req,{');
  });

  it('keeps /api/tars router mounting ./toolMemory', () => {
    const src = readNormalized('api/server/routes/tars/index.js');
    expect(src).toContain("require('./toolMemory')");
  });
});

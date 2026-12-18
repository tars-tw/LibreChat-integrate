const fs = require('fs');
const path = require('path');

const SERVER = path.resolve(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(SERVER, file), 'utf8');

/**
 * Every upload route decrypts the file before anything inspects, reads or stores it. Upstream
 * rewrites these handlers, and a hook lost in a rebase would store ciphertext without an error.
 */
describe('file decryption hooks', () => {
  it.each([
    ['routes/files/files.js', 'librechat_chat', 'assertUploadContentAllowed({'],
    ['routes/files/images.js', 'librechat_image', 'assertUploadContentAllowed({'],
    ['routes/files/avatar.js', 'librechat_avatar', 'fs.readFile('],
    ['routes/convos.js', 'librechat_convo_import', 'await importConversations('],
    ['controllers/agents/v1.js', 'librechat_avatar', 'fs.readFile('],
    ['controllers/assistants/v1.js', 'librechat_avatar', 'fs.readFile('],
    ['services/Files/Audio/STTService.js', 'librechat_stt', 'fs.readFile('],
  ])('%s decrypts as %s before `%s`', (file, channel, consumer) => {
    const source = read(file);
    const hook = source.indexOf('await decryptTarsFileInPlaceIfNeeded(req.file, {');
    expect(hook).toBeGreaterThan(-1);
    const call = source.slice(hook, hook + 300);
    expect(call).toContain(`sourceChannel: '${channel}'`);
    expect(call).toContain('configOverride: req.config?.config?.tars?.fileDecryption');
    expect(source.indexOf(consumer, hook)).toBeGreaterThan(hook);
    expect(source).toContain('isTarsFileDecryptionError(error)');
  });

  it('decrypts both skill uploads ahead of their handlers', () => {
    const source = read('routes/skills.js');
    expect(source.match(/^ {2}decryptTarsSkillUpload,\n {2}\w+Handler,$/gm)).toHaveLength(2);
  });
});

const express = require('express');
const request = require('supertest');

const mockUpdatePlugins = jest.fn((req, res) => res.status(200).send());

jest.mock('~/server/controllers/UserController', () => {
  const handler = (req, res) => res.status(204).send();
  return {
    updateUserPluginsController: (req, res) => mockUpdatePlugins(req, res),
    resendVerificationController: handler,
    getTermsStatusController: handler,
    acceptTermsController: handler,
    verifyEmailController: handler,
    requestEmailChangeController: handler,
    confirmEmailChangeController: handler,
    deleteUserController: handler,
    getUserController: handler,
  };
});

jest.mock('~/server/middleware', () => {
  const pass = (req, res, next) => next();
  return new Proxy({}, { get: () => pass });
});

jest.mock('~/models', () => ({
  updateUserStatefulCodeEnvironment: jest.fn(),
  updateUser: jest.fn(),
}));

jest.mock('../settings', () => (req, res, next) => next());

/** Fails if `rejectTarsManagedToolKey` is lost from the route's middleware chain. */
describe('POST /api/user/plugins', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/user', require('../user'));

  const save = (pluginKey, authField) =>
    request(app)
      .post('/api/user/plugins')
      .send({ pluginKey, action: 'install', auth: { [authField]: 'sk-mine' } });

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.TARS_AUTH_URL = 'http://tars.test';
  });

  afterEach(() => {
    delete process.env.TARS_AUTH_URL;
  });

  it.each([
    ['image_gen_oai', 'IMAGE_GEN_OAI_API_KEY'],
    ['gemini_image_gen', 'GEMINI_API_KEY'],
  ])('refuses a personal key for %s under TARS', async (pluginKey, authField) => {
    const response = await save(pluginKey, authField);

    expect(response.status).toBe(403);
    expect(mockUpdatePlugins).not.toHaveBeenCalled();
  });

  it('still saves the credentials of other tools', async () => {
    expect((await save('wolfram', 'WOLFRAM_APP_ID')).status).toBe(200);
    expect(mockUpdatePlugins).toHaveBeenCalledTimes(1);
  });

  it('still saves an image tool key without TARS', async () => {
    delete process.env.TARS_AUTH_URL;

    expect((await save('image_gen_oai', 'IMAGE_GEN_OAI_API_KEY')).status).toBe(200);
  });
});

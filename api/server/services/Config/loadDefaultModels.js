const {
  createDefaultModelsLoader,
  fetchModels,
  mergeHeaders,
  getAnthropicModels,
  getBedrockModels,
  getAppConfigOptionsFromUser,
  getOpenAIModels,
  getGoogleModels,
  withTarsLiteLLMModels,
} = require('@librechat/api');
const { getAppConfig } = require('./app');

module.exports = createDefaultModelsLoader({
  getAppConfig,
  env: () => process.env,
  fetchModels,
  mergeHeaders,
  getAnthropicModels,
  getBedrockModels,
  getAppConfigOptionsFromUser,
  getOpenAIModels,
  getGoogleModels,
  withTarsLiteLLMModels,
});

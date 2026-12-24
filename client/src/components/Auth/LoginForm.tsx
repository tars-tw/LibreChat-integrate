import React, { useState, useEffect, useContext } from 'react';
import { useForm } from 'react-hook-form';
import { User, Lock } from 'lucide-react';
import { Turnstile } from '@marsidev/react-turnstile';
import { ThemeContext, FieldMessage, Spinner, Button, isDark } from '@librechat/client';
import type { TLoginUser, TStartupConfig } from 'librechat-data-provider';
import type { TAuthContext } from '~/common';
import { AUTH_EMAIL_MAX_LENGTH, getLoginError, validateEmail } from '~/utils';
import { withBasePath } from '~/utils/redirect';
import { useLocalize } from '~/hooks';
import AuthField from './AuthField';

type TLoginFormProps = {
  onSubmit: (data: TLoginUser) => void | Promise<void>;
  startupConfig: TStartupConfig;
  error: Pick<TAuthContext, 'error'>['error'];
};

const LoginForm: React.FC<TLoginFormProps> = ({ onSubmit, startupConfig, error }) => {
  const localize = useLocalize();
  const { theme } = useContext(ThemeContext);
  const tarsLdapEnabled =
    startupConfig?.tarsSso?.enabled === true && startupConfig?.tarsSso?.type === 'ldap';
  const {
    register,
    setValue,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<TLoginUser>({ defaultValues: tarsLdapEnabled ? { use_sso: true } : undefined });
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);

  const useUsernameLogin = startupConfig?.ldap?.username || startupConfig?.tarsAuth;
  const isTars = startupConfig?.tarsAuth === true;
  const validTheme = isDark(theme) ? 'dark' : 'light';
  const requireCaptcha = Boolean(startupConfig.turnstile?.siteKey);
  /** The `webauthn` token lets the browser offer a passkey inline in this field's autofill. */
  const baseAutoComplete = useUsernameLogin ? 'username' : 'email';
  const emailAutoComplete = startupConfig.passkeyLoginEnabled
    ? `${baseAutoComplete} webauthn`
    : baseAutoComplete;
  const useSsoChecked = watch('use_sso');
  const tarsButtonLabel = useSsoChecked
    ? `SSO ${localize('com_auth_login')}`
    : localize('com_auth_login');
  const buttonLabel = isTars ? tarsButtonLabel : localize('com_auth_continue');
  const tarsIconBoxClassName =
    'flex items-center rounded-l-md border border-r-0 border-gray-300 bg-gray-50 px-3 text-gray-500';
  const tarsInputClassName =
    'w-full rounded-r-md border border-gray-300 bg-white px-3.5 py-2.5 text-gray-900 placeholder-gray-400 focus:border-pwc-orange focus:outline-none focus-visible:border-pwc-orange';

  useEffect(() => {
    if (tarsLdapEnabled) {
      setValue('use_sso', true);
    }
  }, [tarsLdapEnabled, setValue]);

  /** A rejected email and password: the password field shows it, the alert above says it. */
  const rejected = error != null && getLoginError(error) === 'com_auth_error_login';

  if (!startupConfig) {
    return null;
  }

  const renderError = (fieldName: 'email' | 'password') => {
    const errorMessage = errors[fieldName]?.message;
    return (
      <FieldMessage
        id={`${fieldName}-error`}
        message={errorMessage ? String(errorMessage) : undefined}
        className="mt-1"
      />
    );
  };

  const emailField = register('email', {
    required: localize(useUsernameLogin ? 'com_auth_username_required' : 'com_auth_email_required'),
    maxLength: useUsernameLogin
      ? { value: 120, message: localize('com_auth_username_too_long') }
      : {
          value: AUTH_EMAIL_MAX_LENGTH,
          message: localize('com_auth_email_max_length_limit', { 0: AUTH_EMAIL_MAX_LENGTH }),
        },
    validate: useUsernameLogin
      ? undefined
      : (value) => validateEmail(value, localize('com_auth_email_pattern')),
  });
  /** An AD password follows the company's own policy, so only a local sign-in checks the length. */
  const passwordField = register('password', {
    required: localize('com_auth_password_required'),
    minLength: useSsoChecked
      ? undefined
      : {
          value: startupConfig?.minPasswordLength || 8,
          message: localize('com_auth_password_min_length'),
        },
    maxLength: { value: 128, message: localize('com_auth_password_max_length') },
  });
  const usernameLabel = useUsernameLogin
    ? localize('com_auth_username').replace(/[ （(].*$/, '')
    : localize('com_auth_email_address');

  return (
    <form
      className={isTars ? 'mt-6' : 'flex flex-col gap-3'}
      aria-label="Login form"
      method="POST"
      onSubmit={handleSubmit((data) => onSubmit(data))}
    >
      {isTars ? (
        <div className="mb-3">
          <div className="flex">
            <span className={tarsIconBoxClassName}>
              <User className="h-5 w-5" />
            </span>
            <input
              type="text"
              id="email"
              autoComplete={emailAutoComplete}
              aria-label={localize('com_auth_email')}
              placeholder={usernameLabel}
              {...emailField}
              aria-invalid={!!errors.email}
              aria-describedby={errors.email ? 'email-error' : undefined}
              className={tarsInputClassName}
            />
          </div>
          {renderError('email')}
        </div>
      ) : (
        <div>
          <AuthField
            type="text"
            id="email"
            autoComplete={emailAutoComplete}
            aria-label={useUsernameLogin ? undefined : localize('com_auth_email')}
            {...emailField}
            aria-invalid={!!errors.email}
            aria-describedby={errors.email ? 'email-error' : undefined}
            label={usernameLabel}
          />
          {renderError('email')}
        </div>
      )}
      {isTars ? (
        <div className="mb-3">
          <div className="flex">
            <span className={tarsIconBoxClassName}>
              <Lock className="h-5 w-5" />
            </span>
            <input
              type="password"
              id="password"
              autoComplete="current-password"
              aria-label={localize('com_auth_password')}
              placeholder={localize('com_auth_password')}
              {...passwordField}
              aria-invalid={!!errors.password || rejected}
              aria-describedby={errors.password ? 'password-error' : undefined}
              className={tarsInputClassName}
            />
          </div>
          {renderError('password')}
        </div>
      ) : (
        <div>
          <AuthField
            type="password"
            id="password"
            autoComplete="current-password"
            {...passwordField}
            aria-invalid={!!errors.password || rejected}
            aria-describedby={errors.password ? 'password-error' : undefined}
            label={localize('com_auth_password')}
          />
          {renderError('password')}
        </div>
      )}
      {!isTars && startupConfig.passwordResetEnabled && (
        <a
          href={withBasePath('/forgot-password')}
          className="text-accent-primary hover:text-accent-primary-hover self-end text-sm font-medium underline decoration-transparent underline-offset-2 transition-colors hover:decoration-current focus-visible:decoration-current"
        >
          {localize('com_auth_password_forgot')}
        </a>
      )}

      {tarsLdapEnabled && (
        <div className="mt-2 flex items-center">
          <input
            type="checkbox"
            id="use_sso"
            aria-label={localize('com_auth_use_ldap_sso')}
            {...register('use_sso')}
            className={`h-4 w-4 rounded ${
              isTars
                ? 'text-pwc-orange focus:ring-pwc-orange border-gray-300'
                : 'border-border-light text-brand-primary focus:ring-brand-primary'
            }`}
          />
          <label
            htmlFor="use_sso"
            className={`ml-2 text-sm ${isTars ? 'text-gray-600' : 'text-text-secondary-alt'}`}
          >
            {localize('com_auth_use_ldap_sso')}
          </label>
        </div>
      )}

      {requireCaptcha && (
        <div className={isTars ? 'my-4 flex justify-center' : 'flex justify-center'}>
          <Turnstile
            siteKey={startupConfig.turnstile!.siteKey}
            options={{
              ...startupConfig.turnstile!.options,
              theme: validTheme,
            }}
            onSuccess={setTurnstileToken}
            onError={() => setTurnstileToken(null)}
            onExpire={() => setTurnstileToken(null)}
          />
        </div>
      )}

      <div className={isTars ? 'mt-6' : 'mt-2'}>
        <Button
          aria-label={buttonLabel}
          data-testid="login-button"
          type="submit"
          disabled={(requireCaptcha && !turnstileToken) || isSubmitting}
          variant="submit"
          shape={isTars ? undefined : 'soft'}
          size={isTars ? undefined : 'auth'}
          className={`w-full ${isTars ? 'h-11 rounded-md text-white' : ''}`}
        >
          {isSubmitting ? <Spinner aria-label={localize('com_ui_submitting')} /> : buttonLabel}
        </Button>
      </div>
    </form>
  );
};

export default LoginForm;

import { describe, expect, it } from 'vitest'
import { getSignInErrorMessage } from '../signInErrors'

const err = (status, message) => ({ response: { status, data: { message } } })

describe('getSignInErrorMessage', () => {
  it('tells a Google-only account to use Google', () => {
    const message = getSignInErrorMessage(
      err(401, 'This account uses social login. Please sign in with Google.'),
    )
    expect(message).toContain('Google sign-in')
    expect(message).toContain('Continue with Google')
  })

  it('points a password-less account at Forgot password?', () => {
    const message = getSignInErrorMessage(
      err(401, 'Password not set. Please use the forgot password option to create one.'),
    )
    expect(message).toContain('Forgot password?')
  })

  it('says when an account is deactivated', () => {
    const message = getSignInErrorMessage(err(401, 'Account has been deactivated'))
    expect(message).toContain('deactivated')
    expect(message).toContain('administrator')
  })

  it('stays generic for a wrong password', () => {
    expect(getSignInErrorMessage(err(401, 'Invalid email or password'))).toBe(
      'Email or password is incorrect.',
    )
  })

  it('never echoes an unrecognised 401 string', () => {
    const message = getSignInErrorMessage(
      err(401, 'This account uses social login. Please sign in with Google. — plus injected text'),
    )
    expect(message).toBe('Email or password is incorrect.')
    expect(message).not.toContain('injected')
  })

  it('keeps a server-written 5xx message', () => {
    expect(getSignInErrorMessage(err(500, 'Something broke on our side'))).toBe(
      'Something broke on our side',
    )
  })

  it('never shows the raw axios "Network Error" string', () => {
    // A request that never left the tab has no response to read, and axios's
    // own message is the literal "Network Error".
    expect(
      getSignInErrorMessage({ code: 'ERR_NETWORK', message: 'Network Error' }),
    ).toMatch(/cannot reach Travio Ghana/i)
    expect(getSignInErrorMessage({ message: 'Network Error' })).not.toBe('Network Error')
    expect(getSignInErrorMessage({})).toBe('Something went wrong. Please try again.')
  })

  it('asks for a pause instead of repeating a rate limit', () => {
    expect(getSignInErrorMessage(err(429, 'Too many attempts'))).toMatch(/wait a few minutes/i)
  })
})

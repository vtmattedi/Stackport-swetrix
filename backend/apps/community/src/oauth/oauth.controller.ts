import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common'
import { ApiTags } from '@nestjs/swagger'
import { Response } from 'express'
import { API_KEY_SCOPES } from '../api-key/api-key.types'
import { isAdminUser } from '../common/admin'
import { checkRateLimit, getIPFromHeaders } from '../common/utils'
import { Auth } from '../auth/decorators'
import { CurrentUserId } from '../auth/decorators/current-user-id.decorator'
import { MultiAuthGuard } from '../auth/guards'
import { OAuthError, OAuthService } from './oauth.service'
import { Restriction } from './oauth.scopes'

const noStore = (res: Response) => res.setHeader('Cache-Control', 'no-store')
const cleanFamily = (value: string) => {
  if (!/^[0-9a-f-]{36}$/i.test(value)) throw new BadRequestException('Invalid ID')
  return value
}

/**
 * OAuth 2.1 authorization server for the MCP endpoint. Sign-in is the app's
 * own session (MW Identity); the consent page lives in the web app and talks
 * to the "request" routes below.
 */
@ApiTags('OAuth')
@Controller()
export class OAuthController {
  constructor(private readonly oauth: OAuthService) {}

  private fail(res: Response, error: unknown) {
    noStore(res)
    if (error instanceof OAuthError)
      return res
        .status(error.status)
        .json({ error: error.error, error_description: error.message })
    throw error
  }

  // -------------------------------------------------------------- discovery

  @Get('.well-known/oauth-authorization-server')
  authorizationServer(@Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'public, max-age=300')
    return this.oauth.metadata()
  }

  @Get(['.well-known/oauth-protected-resource', '.well-known/oauth-protected-resource/mcp'])
  protectedResource(@Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'public, max-age=300')
    return this.oauth.resourceMetadata()
  }

  // ----------------------------------------------------- client-facing flow

  /** These routes are reachable without signing in, so each is rate limited per address. */
  private limit(req: any, action: string, max: number, seconds: number) {
    const ip = getIPFromHeaders(req.headers) || req.ip || ''
    return checkRateLimit(ip, action, max, seconds)
  }

  @Post('oauth/register')
  @HttpCode(201)
  async register(
    @Req() req: any,
    @Body() body: any,
    @Res({ passthrough: true }) res: Response,
  ) {
    noStore(res)
    await this.limit(req, 'oauth-register', 20, 3600)
    try {
      return await this.oauth.registerClient(body || {})
    } catch (error) {
      if (error instanceof OAuthError) {
        res.status(error.status)
        return { error: error.error, error_description: error.message }
      }
      throw error
    }
  }

  @Get('oauth/authorize')
  async authorize(
    @Req() req: any,
    @Query() query: Record<string, string>,
    @Res() res: Response,
  ) {
    noStore(res)
    await this.limit(req, 'oauth-authorize', 60, 600)
    const result = await this.oauth.startAuthorization(query)
    if ('redirectTo' in result) return res.redirect(302, result.redirectTo)
    return res.redirect(302, `/oauth/consent?request=${encodeURIComponent(result.requestId)}`)
  }

  @Post('oauth/token')
  @HttpCode(200)
  async token(
    @Req() req: any,
    @Body() body: Record<string, string>,
    @Res() res: Response,
  ) {
    noStore(res)
    await this.limit(req, 'oauth-token', 300, 600)
    res.setHeader('Pragma', 'no-cache')
    try {
      if (body?.grant_type === 'authorization_code')
        return res.json(await this.oauth.exchangeCode(body))
      if (body?.grant_type === 'refresh_token')
        return res.json(await this.oauth.refresh(body))
      throw new OAuthError('unsupported_grant_type', 'Use authorization_code or refresh_token')
    } catch (error) {
      return this.fail(res, error)
    }
  }

  // ----------------------------------------------- consent page (signed in)

  @Get('oauth/request/:id')
  @Auth()
  async request(@CurrentUserId() userId: string, @Param('id') id: string) {
    return this.oauth.describeRequest(id, userId)
  }

  @Post('oauth/request/:id/decision')
  @Auth()
  @HttpCode(200)
  async decide(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body()
    body: { approve?: boolean; scopes?: string[]; restriction?: Restriction },
  ) {
    return this.oauth.decide(id, userId, {
      approve: body?.approve === true,
      scopes: Array.isArray(body?.scopes) ? body.scopes.map(String) : [],
      restriction: body?.restriction,
    })
  }

  // ------------------------------------------------- connected apps (signed in)

  @Get('oauth/connections')
  @Auth()
  connections(@CurrentUserId() userId: string) {
    return this.oauth.connections(userId)
  }

  @Delete('oauth/connections/:id')
  @Auth()
  @HttpCode(204)
  async revoke(@CurrentUserId() userId: string, @Param('id') id: string) {
    if (!(await this.oauth.revokeFamily(userId, cleanFamily(id))))
      throw new NotFoundException('Connection not found')
  }

  // ---------------------------------------------------------------- for MCP

  /**
   * What the presented credential may do. The MCP server calls this to offer
   * only the tools the credential can use.
   */
  @Get(['v1/oauth/token-info', 'oauth/token-info'])
  @UseGuards(MultiAuthGuard)
  async tokenInfo(@Req() req: any, @Res({ passthrough: true }) res: Response) {
    noStore(res)
    const access = req.user?.apiKeyAccess
    const every = Object.entries(API_KEY_SCOPES).flatMap(([scope, actions]) =>
      actions.map((action) => `${scope}:${action}`),
    )
    return {
      scopes: access && !access.unrestricted ? access.scopes : every,
      allProjects: access ? access.allProjects : true,
      oauth: Boolean(access?.oauth),
      isAdmin: await isAdminUser(req.user.id),
    }
  }
}

import { Module } from '@nestjs/common'
import { UserModule } from '../user/user.module'
import { OAuthController } from './oauth.controller'
import { OAuthService } from './oauth.service'

@Module({
  imports: [UserModule],
  providers: [OAuthService],
  controllers: [OAuthController],
  exports: [OAuthService],
})
export class OAuthModule {}

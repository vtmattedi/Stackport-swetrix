import { Module, forwardRef } from '@nestjs/common'

import { UserModule } from '../user/user.module'
import { ProjectGroupController } from './project-group.controller'
import { ProjectGroupService } from './project-group.service'

@Module({
  imports: [forwardRef(() => UserModule)],
  providers: [ProjectGroupService],
  controllers: [ProjectGroupController],
})
export class ProjectGroupModule {}

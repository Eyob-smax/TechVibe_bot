import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class CreateJobDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  location: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(1500)
  details: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  compensation?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  deadline?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  applyUrl?: string;

  @IsOptional()
  @IsBoolean()
  notifyAdmin?: boolean;
}

export class CloseJobDto {
  @IsOptional()
  @IsIn(['keep', 'edit', 'delete'])
  channelAction?: 'keep' | 'edit' | 'delete';
}

import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateInterviewQuestionDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  question: string;

  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  options: string[];

  @IsInt()
  @Min(0)
  correctOptionId: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  explanation?: string;
}

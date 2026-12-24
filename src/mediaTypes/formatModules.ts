import { epubFormatModule } from './epub/module'
import { fb2FormatModule } from './fb2/module'
import type { FormatModule } from './formatModule'
import { htmlFormatModule } from './html/module'
import { mobiFormatModule } from './mobi/module'
import { pdfFormatModule } from './pdf/module'
import { txtFormatModule } from './txt/module'

export const FORMAT_MODULES: readonly FormatModule[] = [
  htmlFormatModule,
  epubFormatModule,
  fb2FormatModule,
  mobiFormatModule,
  txtFormatModule,
  pdfFormatModule,
]

export const formatModuleById = (formatId: string) =>
  FORMAT_MODULES.find((module) => module.id === formatId)

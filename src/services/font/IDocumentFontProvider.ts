import { IDocument } from "@foxycape/core/kernal/IDocument";
import { FontLoadOptions, IFontProvider } from "@foxycape/core/kernal/services/font/IFontProvider";

export interface IDocumentFontProvider extends IFontProvider {
  activateFont(doc: IDocument, options?: FontLoadOptions): Promise<void>;
}
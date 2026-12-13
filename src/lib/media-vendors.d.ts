// The bundled versions of these two libraries ship without TypeScript
// declarations. Describe only the browser APIs used by the media tools.
declare module 'imagetracerjs' {
  interface TraceOptions {
    numberofcolors: number;
    pathomit: number;
    desc: boolean;
  }
  const imageTracer: {
    imagedataToSVG(pixels: ImageData, options: TraceOptions): string;
  };
  export default imageTracer;
}

declare module 'qrcode' {
  interface RenderOptions {
    width: number;
    errorCorrectionLevel: 'L' | 'M' | 'Q' | 'H';
    margin: number;
  }
  const qrCode: {
    toCanvas(canvas: HTMLCanvasElement, value: string, options: RenderOptions): Promise<HTMLCanvasElement>;
  };
  export default qrCode;
}

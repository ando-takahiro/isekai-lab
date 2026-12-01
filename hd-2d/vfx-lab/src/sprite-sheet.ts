export type SpriteFrameBounds = {
  index:number; column:number; row:number;
  u0:number; v0:number; u1:number; v1:number;
};

/**
 * Converts a top-left, row-major sprite index to Babylon/WebGL UV bounds.
 * The texture must use invertY=true, so the first image row occupies the
 * highest V interval. insetPixels keeps bilinear sampling inside one cell.
 */
export function topLeftFrameBounds(
  index:number, columns:number, rows:number,
  sheetWidth:number, sheetHeight:number, insetPixels=.75,
):SpriteFrameBounds {
  if (!Number.isInteger(columns) || columns < 1 || !Number.isInteger(rows) || rows < 1) throw new RangeError('sprite grid must be positive integers');
  const count=columns*rows, frame=((Math.floor(index)%count)+count)%count;
  const column=frame%columns, row=Math.floor(frame/columns);
  const insetU=insetPixels/sheetWidth, insetV=insetPixels/sheetHeight;
  const left=column/columns+insetU, right=(column+1)/columns-insetU;
  const bottom=1-(row+1)/rows+insetV, top=1-row/rows-insetV;
  return {index:frame,column,row,u0:left,v0:bottom,u1:right,v1:top};
}

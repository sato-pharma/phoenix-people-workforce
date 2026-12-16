# Cuts the photo shadow and stray specks off the carton pictures. Background only: nothing inside a pack's trim changes.
import numpy as np
from PIL import Image
from scipy import ndimage
S="F:/Phoenix Workforce/phoenix-workforce/.claude/skills/"
for src,out,cut in [(S+"cns-identity/assets/tebofortin-intens-120-carton.png","intens.png",200),(S+"cns-identity/assets/tebofortin-forte-80-carton.png","forte.png",200)]:
    a=np.array(Image.open(src).convert("RGBA")); al=a[...,3]
    lab,k=ndimage.label(al>cut); sizes=ndimage.sum(al>cut,lab,range(1,k+1)); keep=lab==(1+int(np.argmax(sizes)))
    if cut: keep=ndimage.binary_fill_holes(keep)
    soft=ndimage.gaussian_filter(keep.astype(float),.8) if cut else keep.astype(float)
    a[...,3]=np.minimum(al,(soft*255)).astype(np.uint8)
    im=Image.fromarray(a); im=im.crop(im.split()[3].getbbox()); im.save("packs/"+out); print(out,im.size,round(im.width/im.height,3),k)

# Royafloxacin and Saginkgo are used as they are: their white faces are transparent, so any clean-up erases the printed name.

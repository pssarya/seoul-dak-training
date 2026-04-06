#!/usr/bin/env python3
import sys, json, os, textwrap
from PIL import Image, ImageDraw, ImageFont, ImageFilter

W, H = 1280, 720

def load_font(size, bold=False):
    candidates = [
        f'/usr/share/fonts/truetype/dejavu/DejaVuSans{"Bold" if bold else ""}.ttf',
        f'/usr/share/fonts/truetype/liberation/LiberationSans-{"Bold" if bold else "Regular"}.ttf',
        '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    ]
    for fp in candidates:
        if os.path.exists(fp):
            try: return ImageFont.truetype(fp, size)
            except: pass
    return ImageFont.load_default()

def draw_rounded_rect(draw, xy, radius, fill=None, outline=None, width=1):
    try: draw.rounded_rectangle(xy, radius=radius, fill=fill, outline=outline, width=width)
    except: draw.rectangle(xy, fill=fill, outline=outline, width=width)

def draw_cursor(draw, cx, cy, size=28):
    pts = [(cx,cy),(cx,cy+size),(cx+size*0.28,cy+size*0.62),(cx+size*0.42,cy+size*0.92),
           (cx+size*0.58,cy+size*0.82),(cx+size*0.42,cy+size*0.55),(cx+size*0.72,cy+size*0.55)]
    pts = [(int(x),int(y)) for x,y in pts]
    # Shadow
    shadow = [(x+2,y+2) for x,y in pts]
    draw.polygon(shadow, fill=(0,0,0,120))
    draw.polygon(pts, fill=(255,255,255,245))
    draw.line(pts+[pts[0]], fill=(30,30,30,220), width=2)

def compose(img_path, step, step_num, total_steps, out_path):
    # Load background
    if img_path and os.path.exists(img_path):
        bg = Image.open(img_path).convert('RGBA')
        r = bg.width/bg.height; tr = W/H
        nw,nh = (W,int(W/r)) if r>tr else (int(H*r),H)
        bg = bg.resize((nw,nh), Image.LANCZOS)
        canvas = Image.new('RGBA',(W,H),(12,12,12,255))
        canvas.paste(bg,((W-nw)//2,(H-nh)//2))
    else:
        canvas = Image.new('RGBA',(W,H),(20,20,20,255))

    # Highlight coords
    hx  = max(0,  int(step.get('hl_x',25)*W/100))
    hy  = max(0,  int(step.get('hl_y',25)*H/100))
    hw  = max(20, int(step.get('hl_w',50)*W/100))
    hh  = max(20, int(step.get('hl_h',20)*H/100))
    hx2 = min(W, hx+hw)
    hy2 = min(H, hy+hh)

    # Dark overlay with clear highlight window
    overlay = Image.new('RGBA',(W,H),(0,0,0,175))
    ov_draw = ImageDraw.Draw(overlay)
    ov_draw.rectangle([hx,hy,hx2,hy2], fill=(0,0,0,0))
    canvas = Image.alpha_composite(canvas, overlay)
    draw = ImageDraw.Draw(canvas)

    # Glow effect around highlight
    for i in range(4,0,-1):
        alpha = int(60 / i)
        draw.rectangle([hx-i*3,hy-i*3,hx2+i*3,hy2+i*3],
                       outline=(255,215,0,alpha), width=2)

    # Yellow border
    draw.rectangle([hx-4,hy-4,hx2+4,hy2+4], outline=(255,215,0,255), width=3)

    # Step badge
    badge_font = load_font(22, bold=True)
    badge_text = f"Step {step_num} of {total_steps}"
    bb = draw.textbbox((0,0), badge_text, font=badge_font)
    bw,bh = bb[2]-bb[0]+30, bb[3]-bb[1]+18
    # Badge shadow
    draw_rounded_rect(draw,[16,16,16+bw+2,16+bh+2], radius=8, fill=(0,0,0,120))
    draw_rounded_rect(draw,[14,14,14+bw,14+bh], radius=8, fill=(255,200,0,245))
    draw.text((29,23), badge_text, font=badge_font, fill=(15,15,15,255))

    # Tooltip
    title_txt = step.get('tooltip_title','') or ''
    body_txt  = step.get('tooltip_body','')  or ''
    side      = step.get('tooltip_side','bottom')

    if title_txt or body_txt:
        TW = 420; T_PAD = 20
        title_f = load_font(23, bold=True)
        body_f  = load_font(17)
        t_lines = textwrap.wrap(title_txt, width=28) if title_txt else []
        b_lines = textwrap.wrap(body_txt,  width=42) if body_txt  else []
        th = T_PAD
        for _ in t_lines: th += 30
        if t_lines and b_lines: th += 10
        for _ in b_lines: th += 24
        th += T_PAD

        cx_hl,cy_hl = hx+hw//2, hy+hh//2
        if   side=='right': tx,ty = hx2+20, cy_hl-th//2
        elif side=='left':  tx,ty = hx-TW-20, cy_hl-th//2
        elif side=='top':   tx,ty = cx_hl-TW//2, hy-th-20
        else:               tx,ty = cx_hl-TW//2, hy2+20

        tx = max(12, min(tx, W-TW-12))
        ty = max(12, min(ty, H-th-12))

        # Tooltip shadow
        draw_rounded_rect(draw,[tx+4,ty+4,tx+TW+4,ty+th+4], radius=12, fill=(0,0,0,80))
        # Tooltip box
        draw_rounded_rect(draw,[tx,ty,tx+TW,ty+th], radius=12,
                          fill=(22,22,24,248), outline=(255,215,0,140), width=2)
        # Left accent bar
        draw.rectangle([tx,ty+12,tx+4,ty+th-12], fill=(255,215,0,200))

        ty2 = ty+T_PAD
        for line in t_lines:
            draw.text((tx+T_PAD+6,ty2), line, font=title_f, fill=(255,255,255,255))
            ty2 += 30
        if t_lines and b_lines: ty2 += 10
        for line in b_lines:
            draw.text((tx+T_PAD+6,ty2), line, font=body_f, fill=(185,185,190,255))
            ty2 += 24

    # Cursor
    cur_x = int(step.get('cursor_x',50)*W/100)
    cur_y = int(step.get('cursor_y',50)*H/100)
    draw_cursor(draw, cur_x, cur_y)

    canvas.convert('RGB').save(out_path,'PNG')

if __name__=='__main__':
    data = json.loads(sys.argv[1])
    compose(data['img_path'],data['step'],data['step_num'],data['total_steps'],data['output_path'])
    print('OK')

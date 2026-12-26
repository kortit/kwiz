import sys; from PIL import Image,ImageChops; D,n,Q=sys.argv[1],int(sys.argv[2]),sys.argv[3]
for k in sys.argv[4:]:
    O=lambda x:Image.open(f'{D}/{k}-{x}.png').convert('RGBA')
    def cut(a,m): a=O(a); m=O(m); a.putalpha(ImageChops.multiply(a.split()[3],m.convert('L'))); return a
    L=[O(x) for x in('creme','miel','roux','brun','ardoise','noir')]+[cut('brun','m_taches'),cut('creme','m_taches'),cut('brun','m_bande'),cut('creme','m_bande')]+[O(x) for x in('chapeau','lunettes','foulard','cloche','bottes')]+[cut('boue','m_boue')]
    S=Image.new('RGBA',(4*n,4*n))
    for i,a in enumerate(L): S.paste(a.resize((n,n),Image.LANCZOS),(i%4*n,i//4*n))
    S.save(f'{D}/feuille-{k}.webp',quality=int(Q),method=6); S.resize((960,960),Image.LANCZOS).save(f'{D}/mini-{k}.webp',quality=85,method=6)

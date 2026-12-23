import sys,urllib.request,re,json
import pyarrow.dataset as ds, pyarrow.fs as fs, pyarrow.compute as pc
x=urllib.request.urlopen("https://overturemaps-us-west-2.s3.amazonaws.com/?prefix=release/&delimiter=/").read().decode()
rel=sorted(set(re.findall(r"release/([0-9][^/<]*)/",x)))[-1]; print(rel)
import os
s=fs.S3FileSystem(anonymous=True,region='us-west-2',proxy_options=os.environ.get('HTTPS_PROXY'),tls_ca_file_path='/root/.ccr/ca-bundle.crt') if True else None
W,S_,E,N=map(float,sys.argv[3].split(","))
f=(pc.field('bbox','xmin')<E)&(pc.field('bbox','xmax')>W)&(pc.field('bbox','ymin')<N)&(pc.field('bbox','ymax')>S_)
th,ty=sys.argv[1:3]
d=ds.dataset(f"overturemaps-us-west-2/release/{rel}/theme={th}/type={ty}/",filesystem=s)
cols=[c for c in ['geometry','names','class','subtype','elevation'] if c in d.schema.names]
import pickle
r=d.to_table(columns=cols,filter=f).to_pylist(); print(ty,len(r)); pickle.dump(r,open(sys.argv[4]+'/'+ty+'.pkl','wb'))

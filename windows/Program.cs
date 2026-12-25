using System;
using System.Diagnostics;
using System.Drawing;
using System.Threading;
using System.Windows.Forms;

namespace Xutu
{
    internal static class Program
    {
        private const string Name=@"Local\Xutu.Codex.Canvas";
        [STAThread]
        private static int Main(string[] args)
        {
            bool test=args.Length==1 && args[0]=="--smoke-test";
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            string suffix=test?"."+Guid.NewGuid().ToString("N"):"";
            using (var single=new Mutex(true,Name+suffix,out var first))
            using (var wake=new EventWaitHandle(false,EventResetMode.AutoReset,Name+".Show"+suffix))
            {
                if (!first) { wake.Set(); return 0; }
                try {
                    using (var canvas=new Canvas(test,wake))
                    {
                        Application.Run(canvas);
                        return canvas.Result;
                    }
                } catch (Exception e) {
                    if (test) Console.Error.WriteLine(e);
                    else MessageBox.Show("无法打开叙图，请检查安装文件和 WebView2 运行时。","叙图画布");
                    return 1;
                }
            }
        }
    }

    // A native no-activate tool window. The underlying desktop app keeps
    // keyboard focus until the user actually clicks the button.
    internal sealed class Tab : Form
    {
        private Point anchor, previous;
        private bool moved;
        public double Position { get; set; } = .38;
        public Action OpenCanvas;
        public Action<double> Reposition;
        protected override bool ShowWithoutActivation => true;
        protected override CreateParams CreateParams
        {
            get { var p=base.CreateParams; p.ExStyle|=0x08000080; return p; }
        }
        public Tab()
        {
            ShowInTaskbar=false;
            FormBorderStyle=FormBorderStyle.None;
            StartPosition=FormStartPosition.Manual;
            AutoScaleMode=AutoScaleMode.None;
            TopMost=true;
            Text="叙图画布";
            AccessibleName="切换到叙图画布";
            DoubleBuffered=true;
            Cursor=Cursors.Hand;
            BackColor=Color.FromArgb(27,69,60);
            ForeColor=Color.White;
        }
        public void Pin(Rectangle frame,IntPtr handle)
        {
            double ratio=Math.Max(1,Host.GetDpiForWindow(handle)/96.0);
            Rectangle visible=Rectangle.Intersect(frame,Screen.FromHandle(handle).WorkingArea);
            if (visible.Width<320 || visible.Height<260) { Hide(); return; }
            int w=(int)(73*ratio),h=(int)(36*ratio),gap=(int)(9*ratio);
            var rect=new Rectangle(visible.Right-w-gap,visible.Top+gap+
                (int)Math.Round((visible.Height-h-2*gap)*Position),w,h);
            if(Bounds!=rect)Bounds=rect;
            if(!Visible)Show();
        }
        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            if(Width<10||Height<10)return;
            int d=Height/2;
            using (var path=new System.Drawing.Drawing2D.GraphicsPath()) {
                path.AddArc(0,0,d,d,180,90);
                path.AddArc(Width-d,0,d,d,270,90);
                path.AddArc(Width-d,Height-d,d,d,0,90);
                path.AddArc(0,Height-d,d,d,90,90);
                path.CloseFigure();
                Region=new Region(path);
            }
            Invalidate();
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            int s=Height/8;
            var g=e.Graphics;
            g.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            using(var pen=new Pen(ForeColor,Math.Max(1,s*.44f))) {
                g.DrawLines(pen,new[]{new Point(3*s,5*s/2),new Point(6*s,4*s),new Point(3*s,11*s/2)});
                g.FillRectangle(Brushes.White,2*s,3*s/2,2*s,2*s);
                g.FillRectangle(Brushes.White,2*s,9*s/2,2*s,2*s);
                g.FillRectangle(Brushes.White,5*s,3*s,2*s,2*s);
            }
            using(var f=new Font("Microsoft YaHei UI",Height*.36f,FontStyle.Regular,GraphicsUnit.Pixel))
                TextRenderer.DrawText(g,"画布",f,new Rectangle(Width*39/100,0,Width*57/100,Height),ForeColor,
                    TextFormatFlags.VerticalCenter|TextFormatFlags.HorizontalCenter|TextFormatFlags.SingleLine|TextFormatFlags.NoPadding);
        }
        protected override void OnMouseDown(MouseEventArgs e)
        {
            if(e.Button!=MouseButtons.Left)return;
            Capture=true;anchor=Cursor.Position; previous=Location; moved=false;
        }
        protected override void OnMouseMove(MouseEventArgs e)
        {
            if(!Capture || e.Button!=MouseButtons.Left)return;
            int dy=Cursor.Position.Y-anchor.Y;
            if(!moved&&Math.Abs(dy)<4)return;
            moved=true;Reposition?.Invoke(previous.Y+dy);
        }
        protected override void OnMouseUp(MouseEventArgs e)
        {
            if(e.Button!=MouseButtons.Left)return;
            Capture=false;
            if(!moved)OpenCanvas?.Invoke();
        }
    }
}

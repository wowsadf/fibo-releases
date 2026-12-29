# Keep the two icon handles alive for the lifetime of the tray.
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class FiboIcon {
  delegate bool Callback(IntPtr hwnd,IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumWindows(Callback fn, IntPtr data);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd,StringBuilder s,int max);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd,StringBuilder s,int max);
  [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr hwnd,uint msg,IntPtr type,IntPtr icon,uint flags,uint timeout,out IntPtr result);
  public static void Refresh(IntPtr small,IntPtr large){
    EnumWindows(delegate(IntPtr h,IntPtr data){
      var title=new StringBuilder(128); var cls=new StringBuilder(128);
      GetWindowText(h,title,128); GetClassName(h,cls,128);
      if(title.ToString()=="Fibo" && cls.ToString()=="Chrome_WidgetWin_1"){
        IntPtr r;
        SendMessageTimeout(h,128,IntPtr.Zero,small,2,250,out r);
        SendMessageTimeout(h,128,new IntPtr(1),large,2,250,out r);
      }
      return true;
    },IntPtr.Zero);
  }
}
"@
$small = New-Object System.Drawing.Icon $Icon,16,16
$large = New-Object System.Drawing.Icon $Icon,48,48

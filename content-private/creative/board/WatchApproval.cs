using System;
using System.Diagnostics;
using System.Media;
using System.Threading;
using System.Windows.Automation;
using System.Windows.Forms;
class WatchApproval {
 static bool Button(AutomationElement root,string label){
  return root.FindFirst(TreeScope.Descendants,new AndCondition(
    new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Button),
    new PropertyCondition(AutomationElement.IsEnabledProperty,true),
    new PropertyCondition(AutomationElement.NameProperty,label)))!=null;
 }
 static bool Pending(AutomationElement root){
  return (Button(root,"Allow once")||Button(root,"Allow once Enter")) && (Button(root,"Deny")||Button(root,"Deny Esc"));
 }
 static string Scan(){
  string state="No desktop window";
  foreach(string app in new[]{"ChatGPT","Codex"})
   foreach(Process p in Process.GetProcessesByName(app))using(p){
    try{
     if(p.MainWindowHandle==IntPtr.Zero)continue;
     var root=AutomationElement.FromHandle(p.MainWindowHandle);
     if(Pending(root))return "Approval pending";
     state="Scanning desktop";
    }catch{state="Window inaccessible";}
   }
  return state;
 }
 static void Sound(){
  SystemSounds.Exclamation.Play();Thread.Sleep(600);SystemSounds.Asterisk.Play();
 }
 static int Main(string[] args){
  if(args.Length==1 && args[0]=="sound"){Sound();Thread.Sleep(1000);return 0;}
  if(args.Length==0)return 1;
  if(args[0]=="test"){
   using(var form=new Form()){
    form.ShowInTaskbar=false;form.Opacity=0;
    form.Controls.Add(new Button{Text="Allow once"});
    form.Controls.Add(new Button{Text="Deny",Top=45});
    form.Shown+=delegate{
     var handle=form.Handle;
     new Thread(delegate(){
      try{
       var root=AutomationElement.FromHandle(handle);
       Console.WriteLine("Matched pair: "+Pending(root));
       form.Invoke(new Action(delegate{form.Controls[1].Enabled=false;}));
       Console.WriteLine("Disabled deny: "+Pending(root));
      }finally{form.BeginInvoke(new Action(form.Close));}
     }).Start();
    };
    Application.Run(form);
   }
   return 0;
  }
  var next=DateTime.MinValue;
  using(var parent=Process.GetProcessById(int.Parse(args[0]))){
   while(!parent.HasExited){
    var state=Scan();
    Console.WriteLine(state);
    if(state!="Approval pending")next=DateTime.MinValue;
    else if(DateTime.UtcNow>=next){Sound();next=DateTime.UtcNow.AddSeconds(15);}
    Thread.Sleep(2000);
   }
  }
  return 0;
 }
}

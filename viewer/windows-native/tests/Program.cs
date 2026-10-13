using RelayDesk.Viewer;

static void Assert(bool value,string message){if(!value)throw new Exception(message);}
var origin=new Uri("https://support.printnexas.com");
var ticket="launch_"+new string('a',64);
var url="relaydesk-native://connect?server="+Uri.EscapeDataString(origin.GetLeftPart(UriPartial.Authority))+"&ticket="+ticket;
Assert(LaunchRequest.Parse(url,origin).Ticket==ticket,"Valid launch did not parse");
foreach(var invalid in new[]{url.Replace("https","http"),url.Replace("printnexas.com","evil.example"),url+"&ticket="+ticket,url+"#fragment",url.Replace("connect?","connect/evil?"),url.Replace(ticket,"short"),url.Replace("relaydesk-native:","https:")}){
    bool rejected=false;try{LaunchRequest.Parse(invalid,origin);}catch(ArgumentException){rejected=true;}Assert(rejected,"Unsafe launch accepted");
}
var center=VideoHost.MapPoint(500,500,1000,1000,1920,1080,false);
Assert(center.HasValue&&Math.Abs(center.Value.X-.5)<.0001&&Math.Abs(center.Value.Y-.5)<.0001,"Letterbox center mapping");
Assert(VideoHost.MapPoint(500,100,1000,1000,1920,1080,false) is null,"Letterbox click reached remote desktop");
Assert(VideoHost.MapPoint(-50,500,1000,1000,1920,1080,true)?.X==0,"Drag outside frame must clamp");
var portrait=VideoHost.MapPoint(500,250,1000,500,1080,1920,false);
Assert(portrait.HasValue&&Math.Abs(portrait.Value.X-.5)<.0001,"Portrait mapping");
Assert(VideoHost.MapPoint(1,1,0,0,0,0,false) is null,"Unready video accepted input");
Console.WriteLine("Native launch origin and video coordinate tests passed.");
await TurnTlsTests.RunAsync();
await SessionClientTests.RunAsync();

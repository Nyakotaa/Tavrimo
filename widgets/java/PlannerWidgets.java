package app.tavrimo.planner;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.RemoteViews;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name="PlannerWidgets")
public class PlannerWidgets extends Plugin {
    private static SharedPreferences cache(Context context) {
        return context.getSharedPreferences("widget_preview", Context.MODE_PRIVATE);
    }
    private static int[] ids(Context c, Class<?> provider) {
        return AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c,provider));
    }
    private static boolean installed(Context c) {
        return ids(c,Classes.class).length + ids(c,Day.class).length > 0;
    }
    @PluginMethod
    public void background(PluginCall call) {
        String id=call.getString("id","");
        if(!id.isEmpty() && !id.matches("[a-f0-9]{32}")){call.reject("Invalid group");return;}
        try {call.resolve(ScheduleWorker.configure(getContext(),id));}
        catch(RuntimeException e){call.reject("Background work unavailable",e);}
    }
    @PluginMethod
    public void publish(PluginCall call) {
        synchronized(PlannerWidgets.class){ publishLocked(call); }
    }
    private void publishLocked(PluginCall call) {
        Context c = getContext();
        if (installed(c)) {
            cache(c).edit().putString("group",call.getString("group","")).putString("items",call.getString("items","[]"))
                .putLong("saved",System.currentTimeMillis()).apply();
            draw(c,true,ids(c,Classes.class));
            draw(c,false,ids(c,Day.class));
        } else cache(c).edit().clear().apply();
        call.resolve();
    }
    // Refresh lessons only. A newer foreground snapshot always wins.
    static synchronized void refreshLessons(Context c,String group,JSONArray weeks,long started) throws Exception {
        SharedPreferences p=cache(c);
        if(!installed(c) || !group.equals(p.getString("group","")) || p.getLong("saved",0)>=started)return;
        SimpleDateFormat fmt=new SimpleDateFormat("yyyy-MM-dd HH:mm",Locale.US);
        fmt.setLenient(false);
        java.util.Set<String> replaced=new java.util.HashSet<>();
        java.util.List<JSONObject> rows=new java.util.ArrayList<>();
        long horizon=started+8L*86400000L;
        for(int w=0;w<weeks.length();w++){
            JSONArray days=weeks.getJSONObject(w).getJSONArray("days");
            for(int d=0;d<days.length();d++){
                JSONObject day=days.getJSONObject(d);
                if(!day.optBoolean("known"))continue;
                String key=day.getString("date");
                replaced.add(key);
                JSONArray lessons=day.getJSONArray("lessons");
                for(int l=0;l<lessons.length();l++){
                    JSONObject lesson=lessons.getJSONObject(l);
                    long start=fmt.parse(key+" "+lesson.getString("start")).getTime();
                    long end=fmt.parse(key+" "+lesson.getString("end")).getTime();
                    if(end<=started || start>horizon)continue;
                    rows.add(new JSONObject().put("lesson",true).put("start",start).put("end",end)
                        .put("title",lesson.getString("subject")).put("room",lesson.optString("room")));
                }
            }
        }
        JSONArray old=new JSONArray(p.getString("items","[]"));
        for(int i=0;i<old.length();i++){
            JSONObject row=old.getJSONObject(i);
            if(!row.optBoolean("lesson") || !replaced.contains(date(row.getLong("start"),"yyyy-MM-dd"))) rows.add(row);
        }
        rows.sort((a,b)->Long.compare(a.optLong("start"),b.optLong("start")));
        p.edit().putString("items",new JSONArray(rows).toString()).putLong("saved",System.currentTimeMillis()).apply();
        draw(c,true,ids(c,Classes.class));
        draw(c,false,ids(c,Day.class));
    }
    public static class Day extends AppWidgetProvider {
        @Override public void onUpdate(Context c,AppWidgetManager manager,int[] ids) {
            draw(c,this instanceof Classes,ids);
        }
        @Override public void onDisabled(Context c) {
            if (!installed(c)) cache(c).edit().clear().apply();
        }
    }
    public static final class Classes extends Day {}

    private static String date(long at,String format) {
        return new SimpleDateFormat(format,new Locale("ru","RU")).format(new Date(at));
    }
    private static void draw(Context c,boolean classes,int[] widgets) {
        long now=System.currentTimeMillis();
        long saved=cache(c).getLong("saved",0);
        RemoteViews view=new RemoteViews(c.getPackageName(),R.layout.tavrimo_widget);
        view.setTextViewText(R.id.widget_header,classes?"ПАРЫ":"ПЛАН ДНЯ");
        view.setTextViewText(R.id.widget_stamp,saved==0?"Tavrimo":"Обновлено "+date(saved,"dd.MM HH:mm"));
        int[] lines={R.id.widget_a,R.id.widget_b,R.id.widget_c};
        int count=0;
        try {
            JSONArray items=new JSONArray(cache(c).getString("items","[]"));
            for(int i=0;i<items.length() && count<lines.length;i++){
                JSONObject item=items.getJSONObject(i);
                long start=item.getLong("start");
                if(item.getLong("end")<=now || (classes&&!item.optBoolean("lesson"))) continue;
                boolean today=date(start,"yyyyMMdd").equals(date(now,"yyyyMMdd"));
                if(!today&&!classes) continue;
                String prefix=item.optBoolean("allDay")?"Весь день":date(start,today?"HH:mm":"dd.MM HH:mm");
                String room=item.optString("room");
                view.setTextViewText(lines[count++],prefix+"   "+item.getString("title")+(room.isEmpty()?"":" · "+room));
            }
        } catch(Exception ignored) { count=0; }
        if(count==0) view.setTextViewText(lines[count++],saved==0 || now-saved>86400000L
            ?"Открой Tavrimo для обновления":classes?"Нет сохранённых пар":"Больше нет событий на сегодня");
        while(count<lines.length) view.setTextViewText(lines[count++],"");
        Intent open=new Intent(c,MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        view.setOnClickPendingIntent(R.id.widget_body,PendingIntent.getActivity(c,0,open,
            PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE));
        AppWidgetManager.getInstance(c).updateAppWidget(widgets,view);
    }
}

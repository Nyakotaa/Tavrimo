package app.tavrimo.planner;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.work.*;
import com.getcapacitor.JSObject;
import java.io.*;
import java.net.*;
import java.util.concurrent.TimeUnit;
import org.json.*;

/** Fetch only public timetable data. No WebView, account tokens or plan writes. */
public final class ScheduleWorker extends Worker {
    private static final String NAME="campus-refresh";
    private static final String BASE="CAMPUS_ENDPOINT";
    private static SharedPreferences prefs(Context c){
        return c.getSharedPreferences(NAME, Context.MODE_PRIVATE);
    }
    public ScheduleWorker(Context c, WorkerParameters params){ super(c, params); }

    static synchronized JSObject configure(Context c,String id){
        SharedPreferences p=prefs(c);
        boolean changed=!id.equals(p.getString("id",""));
        WorkManager wm=WorkManager.getInstance(c);
        if(changed) {
            p.edit().clear().putString("id",id).apply();
            if(id.isEmpty()) wm.cancelUniqueWork(NAME);
        }
        if(!id.isEmpty()){
            PeriodicWorkRequest work=new PeriodicWorkRequest.Builder(ScheduleWorker.class,1,TimeUnit.HOURS)
                .setInputData(new Data.Builder().putString("id",id).build())
                .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build();
            wm.enqueueUniquePeriodicWork(NAME,changed?ExistingPeriodicWorkPolicy.CANCEL_AND_REENQUEUE:ExistingPeriodicWorkPolicy.KEEP,work);
        }
        JSObject result=new JSObject();
        result.put("weeks",p.getString("weeks","[]"));
        result.put("at",p.getLong("at",0));
        return result;
    }

    private JSONObject fetch(String id,int offset) throws Exception {
        HttpURLConnection conn=(HttpURLConnection)new URL(BASE+id+"&offset="+offset).openConnection();
        conn.setConnectTimeout(15000);
        conn.setReadTimeout(55000);
        conn.setInstanceFollowRedirects(false);
        try{
            if(conn.getResponseCode()!=200)throw new IOException();
            try(InputStream in=conn.getInputStream()){
                ByteArrayOutputStream out=new ByteArrayOutputStream();
                byte[] buf=new byte[8192];
                int n;
                while((n=in.read(buf))!=-1){
                    if(out.size()+n>1000000 || isStopped())throw new IOException();
                    out.write(buf,0,n);
                }
                JSONObject week=new JSONObject(out.toString("UTF-8"));
                if(week.optBoolean("stale") || week.getJSONArray("days").length()!=7 || week.getLong("fetched")<=0)
                    throw new IOException();
                return week;
            }
        }finally{conn.disconnect();}
    }
    @Override public Result doWork(){
        Context c=getApplicationContext();
        String id=getInputData().getString("id");
        if(id==null || !id.matches("[a-f0-9]{32}") || !id.equals(prefs(c).getString("id","")))return Result.success();
        long started=System.currentTimeMillis();
        JSONArray weeks=new JSONArray();
        try{
            for(int i=0;i<2;i++){
                if(isStopped())return Result.success();
                weeks.put(fetch(id,i));
            }
            synchronized(ScheduleWorker.class){
                if(isStopped() || !id.equals(prefs(c).getString("id","")))return Result.success();
                prefs(c).edit().putString("weeks",weeks.toString()).putLong("at",System.currentTimeMillis()).apply();
                PlannerWidgets.refreshLessons(c,id,weeks,started);
            }
        }catch(Exception e){return getRunAttemptCount()<2?Result.retry():Result.success();}
        return Result.success();
    }
}
